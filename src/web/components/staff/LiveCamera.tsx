import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RotateCcw, X } from 'lucide-react';
import type { PhotoTask } from '@shared/check-in';
import { apiGet } from '../../lib/api';
import { ActionButton } from '../../ui/kit';
import { MUTED } from './bits';

export interface LivePhoto {
  photo: string;
  photoToken: string;
}

/** Opens a camera inside the page. A file from the gallery is never accepted, only what the camera sees now. */
function useCamera(facing: 'user' | 'environment') {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const close = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);
  useEffect(() => close, [close]);
  const open = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open the camera. Use the phone app, or open this page on your phone.');
    close();
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false }).catch((e: unknown) => {
      const name = e instanceof Error ? e.name : '';
      throw new Error(name === 'NotAllowedError' ? 'The camera is switched off for this page. Allow it next to the web address, then try again.' : name === 'NotFoundError' ? 'This device has no camera. Use your phone.' : 'The camera could not be opened. Close other apps that use it and try again.');
    });
    stream.current = s;
    const v = video.current;
    if (!v) return close();
    v.srcObject = s;
    await v.play().catch(() => undefined);
  }, [facing, close]);
  return { video, open, close };
}

const VIDEO = 'w-full max-h-[60vh] rounded-2xl bg-black object-contain';

/** One live photo with the hand sign the server asks for. The sign is new every time and lasts five minutes. */
export function LivePhotoStep({ value, onChange, onError }: { value: LivePhoto | null; onChange: (p: LivePhoto | null) => void; onError: (message: string) => void }) {
  const { video, open, close } = useCamera('user');
  const [task, setTask] = useState<PhotoTask | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true);
    onChange(null);
    try {
      const { task: next } = await apiGet<{ task: PhotoTask }>('/api/v1/attendance/photo-task');
      setTask(next);
      await open();
    } catch (e) {
      setTask(null);
      onError(e instanceof Error ? e.message : 'The camera could not be opened.');
    } finally {
      setBusy(false);
    }
  }

  function take() {
    const v = video.current;
    if (!v?.videoWidth || !task) return onError('The camera is not ready yet. Try again in a moment.');
    const k = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * k);
    c.height = Math.round(v.videoHeight * k);
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    onChange({ photo: c.toDataURL('image/jpeg', 0.86), photoToken: task.token });
    setTask(null);
    close();
  }

  if (value) {
    return (
      <div className="flex items-center gap-3">
        <img src={value.photo} alt="Your photo" className="h-24 w-24 rounded-2xl object-cover" />
        <ActionButton size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => void start()} loading={busy}>
          Take another photo
        </ActionButton>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {/* Always in the page, because a phone only starts the camera in a picture that is already there. */}
      <div className={task ? 'space-y-3' : 'hidden'}>
        <p className="text-center text-xl font-bold text-[#0E6954] dark:text-emerald-300" aria-live="polite" data-testid="photo-sign">
          {task?.text}
        </p>
        <video ref={video} playsInline muted autoPlay className={`${VIDEO} -scale-x-100`} />
        <div className="flex gap-2">
          <ActionButton variant="primary" size="lg" className="flex-1" icon={<Camera className="h-4 w-4" />} onClick={take}>
            Take the photo
          </ActionButton>
          <ActionButton
            size="lg"
            icon={<X className="h-4 w-4" />}
            onClick={() => {
              setTask(null);
              close();
            }}
          >
            Cancel
          </ActionButton>
        </div>
      </div>
      {!task && (
        <>
          <ActionButton variant="primary" size="lg" className="w-full" icon={<Camera className="h-4 w-4" />} onClick={() => void start()} loading={busy}>
            Open the camera
          </ActionButton>
          <p className={`text-xs ${MUTED}`}>You are asked for a hand sign, a different one each time. Only you and the people who approve your check-in see the photo.</p>
        </>
      )}
    </div>
  );
}

/** Reads a QR code with the camera and closes by itself. */
export function CodeScanner({ onCode, onClose, onError }: { onCode: (code: string) => void; onClose: () => void; onError: (message: string) => void }) {
  const { video, open, close } = useCamera('environment');
  const done = useRef(false);
  const calls = useRef({ onCode, onClose, onError });
  calls.current = { onCode, onClose, onError };
  useEffect(() => {
    let timer = 0;
    done.current = false;
    void (async () => {
      try {
        const [{ default: read }] = await Promise.all([import('jsqr'), open()]);
        const c = document.createElement('canvas');
        const g = c.getContext('2d', { willReadFrequently: true })!;
        const look = () => {
          const v = video.current;
          if (done.current) return;
          if (v?.videoWidth) {
            const k = Math.min(1, 720 / v.videoWidth);
            c.width = Math.round(v.videoWidth * k);
            c.height = Math.round(v.videoHeight * k);
            g.drawImage(v, 0, 0, c.width, c.height);
            const hit = read(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data;
            if (hit) {
              done.current = true;
              close();
              return calls.current.onCode(hit);
            }
          }
          timer = window.setTimeout(look, 200);
        };
        look();
      } catch (e) {
        if (done.current) return;
        calls.current.onError(e instanceof Error ? e.message : 'The camera could not be opened.');
        calls.current.onClose();
      }
    })();
    return () => {
      done.current = true;
      window.clearTimeout(timer);
      close();
    };
  }, [open, close, video]);
  return (
    <div className="space-y-3">
      <video ref={video} playsInline muted autoPlay className={VIDEO} />
      <ActionButton size="lg" className="w-full" icon={<X className="h-4 w-4" />} onClick={onClose}>
        Stop scanning
      </ActionButton>
    </div>
  );
}
