import { useState, useEffect, useRef, useCallback } from 'react';

interface UseResizableWidthOptions {
  initialWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  minRemainingWidth?: number;
}

export function useResizableWidth({
  initialWidth = 340,
  minWidth = 270,
  maxWidth = 480,
  minRemainingWidth = 380,
}: UseResizableWidthOptions = {}) {
  const [width, setWidth] = useState(initialWidth);
  const isResizingRef = useRef(false);
  const containerRef = useRef<HTMLElement>(null);

  const getClampedMax = useCallback(() => {
    if (!containerRef.current || typeof window === 'undefined') return maxWidth;
    const leftEdge = containerRef.current.getBoundingClientRect().left;
    const available = window.innerWidth - leftEdge;
    return Math.min(maxWidth, Math.max(minWidth, available - minRemainingWidth));
  }, [maxWidth, minWidth, minRemainingWidth]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingRef.current || !containerRef.current) return;
      const leftEdge = containerRef.current.getBoundingClientRect().left;
      const clampedMax = getClampedMax();
      const nextWidth = Math.min(Math.max(e.clientX - leftEdge, minWidth), clampedMax);
      setWidth(nextWidth);
    };

    const handleMouseUp = () => {
      if (!isResizingRef.current) return;
      isResizingRef.current = false;
      document.body.style.cursor = 'default';
      document.body.style.userSelect = 'auto';
    };

    const handleResize = () => {
      const clampedMax = getClampedMax();
      setWidth((prev) => Math.min(prev, clampedMax));
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('resize', handleResize);
    };
  }, [getClampedMax, minWidth]);

  const startResizing = useCallback(() => {
    isResizingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  return { width, containerRef, startResizing };
}