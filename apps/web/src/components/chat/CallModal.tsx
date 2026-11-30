import { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  addDoc,
  setDoc,
  getDoc,
  onSnapshot,
  query,
  where,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff } from 'lucide-react';

export interface CallPeer {
  uid: string;
  displayName: string;
  photoURL?: string;
}

interface CallModalProps {
  currentUser: CallPeer | null;
  outgoingCall: { peer: CallPeer; type: 'audio' | 'video' } | null;
  onCloseCall: () => void;
}

const RTC_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ],
};

export default function CallModal({
  currentUser,
  outgoingCall,
  onCloseCall,
}: CallModalProps) {
  const [incomingCall, setIncomingCall] = useState<{
    callId: string;
    callerName: string;
    callType: 'audio' | 'video';
  } | null>(null);

  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [callType, setCallType] = useState<'audio' | 'video'>('audio');
  const [peerName, setPeerName] = useState('');
  const [status, setStatus] = useState<'ringing' | 'connected' | 'ended'>('ringing');
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [mediaError, setMediaError] = useState('');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  const cleanupStreams = () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setActiveCallId(null);
    setIncomingCall(null);
    setElapsedSec(0);
    setMediaError('');
  };

  // Listen for incoming calls safely
  useEffect(() => {
    if (!currentUser?.uid) return;
    const q = query(
      collection(db, 'calls'),
      where('calleeId', '==', currentUser.uid),
      where('status', '==', 'ringing')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty && !activeCallId) {
          const d = snap.docs[0];
          const data = d.data();
          setIncomingCall({
            callId: d.id,
            callerName: data.callerName || 'SUTRAA User',
            callType: data.callType === 'video' ? 'video' : 'audio',
          });
        } else if (snap.empty) {
          setIncomingCall(null);
        }
      },
      (err) => {
        console.warn('Incoming call listener blocked by Firestore rules:', err.message);
      }
    );
    return () => unsub();
  }, [currentUser?.uid, activeCallId]);

  useEffect(() => {
    if (status !== 'connected' || !activeCallId) return;
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [status, activeCallId]);

  // Start outgoing call
  useEffect(() => {
    if (!outgoingCall || !currentUser) return;
    let cancelled = false;
    let unsubCallDoc: (() => void) | undefined;
    let unsubAnswerIce: (() => void) | undefined;

    const startCall = async () => {
      setMediaError('');
      setCallType(outgoingCall.type);
      setPeerName(outgoingCall.peer.displayName);
      setStatus('ringing');

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: outgoingCall.type === 'video',
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;

        const pc = new RTCPeerConnection(RTC_SERVERS);
        pcRef.current = pc;

        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const remoteStream = new MediaStream();
        pc.ontrack = (event) => {
          event.streams[0]?.getTracks().forEach((t) => remoteStream.addTrack(t));
          if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
        };

        const callDocRef = doc(collection(db, 'calls'));
        setActiveCallId(callDocRef.id);
        const offerCandidates = collection(callDocRef, 'offerCandidates');
        const answerCandidates = collection(callDocRef, 'answerCandidates');

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            addDoc(offerCandidates, event.candidate.toJSON()).catch(() => {});
          }
        };

        const offerDescription = await pc.createOffer();
        await pc.setLocalDescription(offerDescription);

        await setDoc(callDocRef, {
          callerId: currentUser.uid,
          callerName: currentUser.displayName,
          calleeId: outgoingCall.peer.uid,
          calleeName: outgoingCall.peer.displayName,
          callType: outgoingCall.type,
          status: 'ringing',
          offer: { type: offerDescription.type, sdp: offerDescription.sdp },
          createdAt: new Date().toISOString(),
        });

        unsubCallDoc = onSnapshot(
          callDocRef,
          async (snapshot) => {
            const data = snapshot.data();
            if (!data) return;
            if (!pc.currentRemoteDescription && data.answer) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
              setStatus('connected');
            }
            if (data.status === 'ended') {
              cleanupStreams();
              onCloseCall();
            }
          },
          (err) => setMediaError(err.message)
        );

        unsubAnswerIce = onSnapshot(
          answerCandidates,
          (snapshot) => {
            snapshot.docChanges().forEach((change) => {
              if (change.type === 'added') {
                pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
              }
            });
          },
          () => {}
        );
      } catch (err: unknown) {
        setMediaError(
          err instanceof Error
            ? err.message
            : 'Camera/Microphone or Firestore permission denied.'
        );
      }
    };

    startCall();
    return () => {
      cancelled = true;
      unsubCallDoc?.();
      unsubAnswerIce?.();
    };
  }, [outgoingCall, currentUser]);

  const handleAcceptIncoming = async () => {
    if (!incomingCall) return;
    const { callId, callerName, callType: type } = incomingCall;
    setIncomingCall(null);
    setActiveCallId(callId);
    setPeerName(callerName);
    setCallType(type);
    setStatus('connected');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === 'video',
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;

      const pc = new RTCPeerConnection(RTC_SERVERS);
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const remoteStream = new MediaStream();
      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((t) => remoteStream.addTrack(t));
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
      };

      const callDocRef = doc(db, 'calls', callId);
      const offerCandidates = collection(callDocRef, 'offerCandidates');
      const answerCandidates = collection(callDocRef, 'answerCandidates');

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          addDoc(answerCandidates, event.candidate.toJSON()).catch(() => {});
        }
      };

      const callSnap = await getDoc(callDocRef);
      const callData = callSnap.data();
      if (callData?.offer) {
        await pc.setRemoteDescription(new RTCSessionDescription(callData.offer));
        const answerDescription = await pc.createAnswer();
        await pc.setLocalDescription(answerDescription);

        await updateDoc(callDocRef, {
          status: 'connected',
          answer: { type: answerDescription.type, sdp: answerDescription.sdp },
        });
      }

      onSnapshot(
        callDocRef,
        (snap) => {
          if (snap.data()?.status === 'ended') {
            cleanupStreams();
            onCloseCall();
          }
        },
        () => {}
      );

      onSnapshot(
        offerCandidates,
        (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added') {
              pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
            }
          });
        },
        () => {}
      );
    } catch (err: unknown) {
      setMediaError(err instanceof Error ? err.message : 'Unable to access mic/camera');
    }
  };

  const handleEndCall = async () => {
    const targetId = activeCallId || incomingCall?.callId;
    if (targetId) {
      try {
        await updateDoc(doc(db, 'calls', targetId), { status: 'ended' });
      } catch {
        // Ignore if already cleaned up
      }
    }
    cleanupStreams();
    onCloseCall();
  };

  const toggleMic = () => {
    const audioTrack = localStreamRef.current?.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      setMicMuted(!audioTrack.enabled);
    }
  };

  const toggleCam = () => {
    const videoTrack = localStreamRef.current?.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setCamOff(!videoTrack.enabled);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  if (incomingCall && !activeCallId) {
    return (
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-sm bg-[#0A1614] border border-[#00FF85]/40 rounded-2xl p-4 shadow-[0_12px_40px_rgba(0,255,133,0.18)] flex items-center justify-between gap-3">
        <div>
          <p className="text-xs text-[#00FF85] font-semibold uppercase tracking-wider">
            Incoming {incomingCall.callType} call
          </p>
          <p className="text-sm font-bold text-white mt-0.5">{incomingCall.callerName}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleEndCall}
            className="p-2.5 rounded-full bg-red-500/20 text-red-400 hover:bg-red-500 hover:text-white transition-colors"
          >
            <PhoneOff size={18} />
          </button>
          <button
            type="button"
            onClick={handleAcceptIncoming}
            className="p-2.5 rounded-full bg-[#00FF85] text-black hover:bg-[#00e677] transition-colors animate-pulse"
          >
            <Phone size={18} />
          </button>
        </div>
      </div>
    );
  }

  if (!outgoingCall && !activeCallId) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#040B0A]/95 backdrop-blur-xl flex flex-col items-center justify-between p-6 pt-safe pb-safe">
      <div className="text-center mt-6">
        <span className="px-3 py-1 rounded-full bg-[#00FF85]/10 text-[#00FF85] text-xs font-medium">
          {callType === 'video' ? 'Encrypted Video Call' : 'Encrypted Voice Call'}
        </span>
        <h3 className="text-2xl font-bold text-white mt-3">{peerName}</h3>
        <p className="text-sm text-gray-400 mt-1">
          {status === 'connected' ? formatTimer(elapsedSec) : 'Calling...'}
        </p>
      </div>

      {mediaError ? (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-xs p-4 rounded-xl max-w-sm text-center">
          {mediaError}
        </div>
      ) : callType === 'video' ? (
        <div className="relative w-full max-w-2xl aspect-video bg-[#0A1211] border border-white/10 rounded-2xl overflow-hidden">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="w-full h-full object-cover"
          />
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="absolute bottom-3 right-3 w-28 sm:w-36 aspect-video rounded-xl object-cover border border-white/20 bg-black"
          />
        </div>
      ) : (
        <div className="w-28 h-28 rounded-full bg-[#00FF85]/15 border-2 border-[#00FF85]/40 flex items-center justify-center text-4xl font-bold text-[#00FF85] animate-pulse">
          {peerName.charAt(0).toUpperCase()}
          <video ref={remoteVideoRef} autoPlay playsInline className="hidden" />
        </div>
      )}

      <div className="flex items-center gap-4 mb-6">
        <button
          type="button"
          onClick={toggleMic}
          className={`p-4 rounded-full border transition-colors ${
            micMuted
              ? 'bg-red-500/20 border-red-500/40 text-red-400'
              : 'bg-white/10 border-white/10 text-white hover:bg-white/20'
          }`}
        >
          {micMuted ? <MicOff size={20} /> : <Mic size={20} />}
        </button>

        {callType === 'video' && (
          <button
            type="button"
            onClick={toggleCam}
            className={`p-4 rounded-full border transition-colors ${
              camOff
                ? 'bg-red-500/20 border-red-500/40 text-red-400'
                : 'bg-white/10 border-white/10 text-white hover:bg-white/20'
            }`}
          >
            {camOff ? <VideoOff size={20} /> : <Video size={20} />}
          </button>
        )}

        <button
          type="button"
          onClick={handleEndCall}
          className="p-4 rounded-full bg-red-500 hover:bg-red-600 text-white shadow-lg transition-colors"
        >
          <PhoneOff size={22} />
        </button>
      </div>
    </div>
  );
}