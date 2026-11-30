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
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff, Volume2 } from 'lucide-react';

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
  const [mediaNotice, setMediaNotice] = useState('');

  // Stable refs so parent re-renders never tear down an active WebRTC call
  const currentUserRef = useRef<CallPeer | null>(currentUser);
  currentUserRef.current = currentUser;

  const onCloseCallRef = useRef(onCloseCall);
  onCloseCallRef.current = onCloseCall;

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  const attachStreamsToElements = () => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
      remoteAudioRef.current.play().catch(() => {});
    }
  };

  const cleanupStreams = () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    pendingCandidatesRef.current = [];
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setActiveCallId(null);
    setIncomingCall(null);
    setElapsedSec(0);
    setMicMuted(false);
    setCamOff(false);
    setMediaNotice('');
  };

  // Re-attach media streams whenever UI updates (e.g. ringing -> connected)
  useEffect(() => {
    attachStreamsToElements();
  }, [status, callType, activeCallId]);

  // Listen for incoming calls on currentUser.uid
  const currentUid = currentUser?.uid;
  useEffect(() => {
    if (!currentUid) return;
    const q = query(
      collection(db, 'calls'),
      where('calleeId', '==', currentUid)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        if (activeCallId) return;
        const now = Date.now();
        const activeRinging = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Record<string, any>))
          .filter((c) => {
            if (c.status !== 'ringing') return false;
            const createdMs = c.createdAt ? Date.parse(c.createdAt) : now;
            return now - createdMs < 120000;
          })
          .sort((a, b) => Date.parse(b.createdAt || '0') - Date.parse(a.createdAt || '0'));

        if (activeRinging.length > 0) {
          const latest = activeRinging[0];
          setIncomingCall({
            callId: latest.id,
            callerName: latest.callerName || 'SUTRAA User',
            callType: latest.callType === 'video' ? 'video' : 'audio',
          });
        } else {
          setIncomingCall(null);
        }
      },
      (err) => {
        console.warn('Incoming call listener error:', err.message);
      }
    );

    return () => unsub();
  }, [currentUid, activeCallId]);

  // Incoming ringtone pulse
  useEffect(() => {
    if (!incomingCall || activeCallId) return;
    const playBeep = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 520;
        gain.gain.value = 0.06;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        setTimeout(() => {
          osc.stop();
          ctx.close().catch(() => {});
        }, 250);
      } catch {
        // Autoplay blocked until interaction
      }
    };

    playBeep();
    const ringTimer = setInterval(playBeep, 2400);
    return () => clearInterval(ringTimer);
  }, [incomingCall, activeCallId]);

  // Connected call duration timer
  useEffect(() => {
    if (status !== 'connected' || !activeCallId) return;
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [status, activeCallId]);

  // Start outgoing call (only re-runs when outgoingCall changes, NOT on parent re-renders)
  useEffect(() => {
    const caller = currentUserRef.current;
    if (!outgoingCall || !caller) return;

    let cancelled = false;
    let unsubCallDoc: (() => void) | undefined;
    let unsubAnswerIce: (() => void) | undefined;

    const startCall = async () => {
      setMediaNotice('');
      setCallType(outgoingCall.type);
      setPeerName(outgoingCall.peer.displayName);
      setStatus('ringing');
      pendingCandidatesRef.current = [];

      try {
        // 1. Get local audio/video stream first
        let stream: MediaStream | null = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: outgoingCall.type === 'video',
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            setMediaNotice('Camera not found — continuing with voice.');
          } catch {
            setMediaNotice('Microphone permission blocked or missing.');
          }
        }

        if (cancelled) {
          stream?.getTracks().forEach((t) => t.stop());
          return;
        }

        if (stream) {
          localStreamRef.current = stream;
        }

        // 2. Setup RTCPeerConnection + Remote Stream
        const pc = new RTCPeerConnection(RTC_SERVERS);
        pcRef.current = pc;

        const remoteStream = new MediaStream();
        remoteStreamRef.current = remoteStream;

        stream?.getTracks().forEach((track) => {
          pc.addTrack(track, stream!);
        });

        pc.ontrack = (event) => {
          if (event.streams && event.streams[0]) {
            event.streams[0].getTracks().forEach((t) => {
              if (!remoteStream.getTracks().some((rt) => rt.id === t.id)) {
                remoteStream.addTrack(t);
              }
            });
          } else if (event.track) {
            remoteStream.addTrack(event.track);
          }
          attachStreamsToElements();
        };

        attachStreamsToElements();

        const callDocRef = doc(collection(db, 'calls'));
        setActiveCallId(callDocRef.id);
        const offerCandidates = collection(callDocRef, 'offerCandidates');
        const answerCandidates = collection(callDocRef, 'answerCandidates');

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            addDoc(offerCandidates, event.candidate.toJSON()).catch(() => {});
          }
        };

        // 3. Create SDP Offer BEFORE writing 'ringing' doc so receiver gets offer immediately
        const offerDescription = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: outgoingCall.type === 'video',
        });
        await pc.setLocalDescription(offerDescription);

        await setDoc(callDocRef, {
          callerId: caller.uid,
          callerName: caller.displayName,
          calleeId: outgoingCall.peer.uid,
          calleeName: outgoingCall.peer.displayName,
          callType: outgoingCall.type,
          status: 'ringing',
          offer: { type: offerDescription.type, sdp: offerDescription.sdp },
          createdAt: new Date().toISOString(),
        });

        // 4. Listen for Receiver Answer & Hangup
        unsubCallDoc = onSnapshot(
          callDocRef,
          async (snapshot) => {
            const data = snapshot.data();
            if (!data) return;

            if (!pc.currentRemoteDescription && data.answer) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
              for (const cand of pendingCandidatesRef.current) {
                await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              }
              pendingCandidatesRef.current = [];
              setStatus('connected');
              attachStreamsToElements();
            } else if (data.status === 'connected') {
              setStatus('connected');
            }

            if (data.status === 'ended') {
              cleanupStreams();
              onCloseCallRef.current();
            }
          },
          (err) => setMediaNotice(err.message)
        );

        // 5. Listen for Receiver ICE Candidates
        unsubAnswerIce = onSnapshot(
          answerCandidates,
          (snapshot) => {
            snapshot.docChanges().forEach((change) => {
              if (change.type === 'added') {
                const candData = change.doc.data() as RTCIceCandidateInit;
                if (pc.remoteDescription) {
                  pc.addIceCandidate(new RTCIceCandidate(candData)).catch(() => {});
                } else {
                  pendingCandidatesRef.current.push(candData);
                }
              }
            });
          },
          () => {}
        );
      } catch (err: unknown) {
        setMediaNotice(err instanceof Error ? err.message : 'Unable to start call.');
      }
    };

    startCall();
    return () => {
      cancelled = true;
      unsubCallDoc?.();
      unsubAnswerIce?.();
    };
  }, [outgoingCall]);

  const handleAcceptIncoming = async () => {
    if (!incomingCall) return;
    const { callId, callerName, callType: type } = incomingCall;
    setIncomingCall(null);
    setActiveCallId(callId);
    setPeerName(callerName);
    setCallType(type);
    setStatus('connected');
    pendingCandidatesRef.current = [];

    try {
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: type === 'video',
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch {
          setMediaNotice('Microphone permission blocked on receiver.');
        }
      }

      if (stream) {
        localStreamRef.current = stream;
      }

      const pc = new RTCPeerConnection(RTC_SERVERS);
      pcRef.current = pc;

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      stream?.getTracks().forEach((track) => {
        pc.addTrack(track, stream!);
      });

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          event.streams[0].getTracks().forEach((t) => {
            if (!remoteStream.getTracks().some((rt) => rt.id === t.id)) {
              remoteStream.addTrack(t);
            }
          });
        } else if (event.track) {
          remoteStream.addTrack(event.track);
        }
        attachStreamsToElements();
      };

      attachStreamsToElements();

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
        for (const cand of pendingCandidatesRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        pendingCandidatesRef.current = [];

        const answerDescription = await pc.createAnswer();
        await pc.setLocalDescription(answerDescription);

        await updateDoc(callDocRef, {
          status: 'connected',
          answer: { type: answerDescription.type, sdp: answerDescription.sdp },
        });
      } else {
        await updateDoc(callDocRef, { status: 'connected' });
      }

      onSnapshot(
        callDocRef,
        (snap) => {
          if (snap.data()?.status === 'ended') {
            cleanupStreams();
            onCloseCallRef.current();
          }
        },
        () => {}
      );

      onSnapshot(
        offerCandidates,
        (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added') {
              const candData = change.doc.data() as RTCIceCandidateInit;
              if (pc.remoteDescription) {
                pc.addIceCandidate(new RTCIceCandidate(candData)).catch(() => {});
              } else {
                pendingCandidatesRef.current.push(candData);
              }
            }
          });
        },
        () => {}
      );
    } catch (err: unknown) {
      setMediaNotice(err instanceof Error ? err.message : 'Unable to connect call');
    }
  };

  const handleEndCall = async () => {
    const targetId = activeCallId || incomingCall?.callId;
    if (targetId) {
      try {
        await updateDoc(doc(db, 'calls', targetId), { status: 'ended' });
      } catch {
        // Ignore
      }
    }
    cleanupStreams();
    onCloseCallRef.current();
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

  // Incoming Call Banner
  if (incomingCall && !activeCallId) {
    return (
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[92%] max-w-sm bg-[#0A1614] border-2 border-[#00FF85] rounded-2xl p-4 shadow-[0_12px_50px_rgba(0,255,133,0.3)] flex items-center justify-between gap-3">
        <div>
          <p className="text-xs text-[#00FF85] font-bold uppercase tracking-wider animate-pulse">
            Incoming {incomingCall.callType} call
          </p>
          <p className="text-base font-bold text-white mt-0.5">{incomingCall.callerName}</p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleEndCall}
            title="Decline"
            className="p-3 rounded-full bg-red-500/20 text-red-400 hover:bg-red-500 hover:text-white transition-colors"
          >
            <PhoneOff size={18} />
          </button>
          <button
            type="button"
            onClick={handleAcceptIncoming}
            title="Accept"
            className="p-3 rounded-full bg-[#00FF85] text-black hover:bg-[#00e677] transition-colors animate-bounce"
          >
            <Phone size={18} />
          </button>
        </div>
      </div>
    );
  }

  if (!outgoingCall && !activeCallId) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-[#040B0A]/95 backdrop-blur-xl flex flex-col items-center justify-between p-6 pt-safe pb-safe">
      {/* Dedicated visible audio element so Chrome never suppresses WebRTC voice playback */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="sr-only" />

      <div className="text-center mt-6">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#00FF85]/10 text-[#00FF85] text-xs font-medium">
          <Volume2 size={13} />
          {callType === 'video' ? 'Encrypted Video Call' : 'Encrypted Voice Call'}
        </span>
        <h3 className="text-2xl font-bold text-white mt-3">{peerName}</h3>
        <p className="text-sm text-gray-400 mt-1">
          {status === 'connected' ? formatTimer(elapsedSec) : 'Ringing...'}
        </p>
        {mediaNotice && (
          <p className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-1.5 mt-3 max-w-xs mx-auto">
            {mediaNotice}
          </p>
        )}
      </div>

      {callType === 'video' ? (
        <div className="relative w-full max-w-2xl aspect-video bg-[#0A1211] border border-white/10 rounded-2xl overflow-hidden">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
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
        </div>
      )}

      <div className="flex items-center gap-4 mb-6">
        <button
          type="button"
          onClick={toggleMic}
          title={micMuted ? 'Unmute Mic' : 'Mute Mic'}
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
            title={camOff ? 'Turn Camera On' : 'Turn Camera Off'}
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
          title="End Call"
          className="p-4 rounded-full bg-red-500 hover:bg-red-600 text-white shadow-lg transition-colors"
        >
          <PhoneOff size={22} />
        </button>
      </div>
    </div>
  );
}