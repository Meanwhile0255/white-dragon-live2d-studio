import { useCallback, useEffect, useRef, useState } from 'react';
import type { MusicChoice } from '../components/OptionMenu';
import { useI18n } from '../i18n/translations';

const MUSIC_CONSENT_KEY = 'live2d-studio-bgm-consent';

function readMusicConsent(): 'on' | 'off' | null {
  try {
    const value = window.localStorage.getItem(MUSIC_CONSENT_KEY);
    return value === 'on' || value === 'off' ? value : null;
  } catch {
    return null;
  }
}

function writeMusicConsent(value: 'on' | 'off'): void {
  try {
    window.localStorage.setItem(MUSIC_CONSENT_KEY, value);
  } catch {
    // ignore
  }
}

// Probe a candidate separately so bad files never replace working media.
export function validateMedia(url: string, type: 'image' | 'audio'): Promise<boolean> {
  return new Promise((resolve) => {
    const media = type === 'image' ? new Image() : new Audio();
    const timer = window.setTimeout(() => finish(false), 12_000);
    function finish(valid: boolean) {
      window.clearTimeout(timer);
      media.onerror = null;
      if (media instanceof HTMLAudioElement) {
        media.oncanplay = null;
        media.removeAttribute('src');
        media.load();
      } else {
        media.onload = null;
      }
      resolve(valid);
    }
    media.onerror = () => finish(false);
    if (media instanceof HTMLAudioElement) {
      media.preload = 'auto';
      media.oncanplay = () => finish(true);
    } else {
      media.onload = () => finish(media.naturalWidth > 0 && media.naturalHeight > 0);
    }
    media.src = url;
  });
}

const defaultBgm = `${import.meta.env.BASE_URL}bgm/default.m4a`;

export function useStudioMusic(isObsMode: boolean, notify: (message: string) => void) {
  const { t } = useI18n();
  const bgmRef = useRef<HTMLAudioElement>(null);
  const musicFileRef = useRef<HTMLInputElement>(null);
  const [musicChoice, setMusicChoice] = useState<MusicChoice>(() =>
    import.meta.env.HAS_DEFAULT_MUSIC && readMusicConsent() === 'on' ? 'default' : 'off'
  );
  const [customMusicUrl, setCustomMusicUrl] = useState<string | null>(null);
  const choiceRef = useRef(musicChoice);
  const urlRef = useRef<string | null>(null);
  const loadId = useRef(0);
  const playbackId = useRef(0);
  const failureMessage = useRef(t.playbackFailed);
  failureMessage.current = t.playbackFailed;

  const applyMusic = useCallback(
    (choice: MusicChoice, auto = false) => {
      const audio = bgmRef.current;
      if (!audio || isObsMode) return;
      const id = ++playbackId.current;
      choiceRef.current = choice;
      setMusicChoice(choice);
      if (!auto) writeMusicConsent(choice === 'default' ? 'on' : 'off');
      if (choice === 'off') {
        audio.pause();
        return;
      }
      const src = choice === 'custom' && urlRef.current ? urlRef.current : defaultBgm;
      if (audio.getAttribute('src') !== src) audio.src = src;
      audio.volume = 0.5;
      void audio.play().catch((err: unknown) => {
        if (id !== playbackId.current) return;
        // Restore a returning user's preference on the first gesture if autoplay is blocked.
        if (auto && err instanceof DOMException && err.name === 'NotAllowedError') return;
        choiceRef.current = 'off';
        setMusicChoice('off');
        writeMusicConsent('off');
        notify(failureMessage.current);
      });
    },
    [isObsMode, notify]
  );

  const handlePickMusic = useCallback(() => musicFileRef.current?.click(), []);
  const handleChangeMusic = useCallback(
    (choice: MusicChoice) => {
      ++loadId.current;
      if (choice === 'custom' && !urlRef.current) return handlePickMusic();
      applyMusic(choice);
    },
    [applyMusic, handlePickMusic]
  );

  const handleMusicFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      const id = ++loadId.current;
      const url = URL.createObjectURL(file);
      const audio = file.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|ogg|flac|webm)$/i.test(file.name);
      if (!audio || !(await validateMedia(url, 'audio')) || id !== loadId.current) {
        URL.revokeObjectURL(url);
        if (id === loadId.current) notify(t.invalidMusic);
        return;
      }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;
      setCustomMusicUrl(url);
      applyMusic('custom');
    },
    [applyMusic, notify, t.invalidMusic]
  );

  useEffect(() => {
    if (isObsMode) return;
    applyMusic(choiceRef.current, true);
    const onGesture = () => {
      if (choiceRef.current !== 'off' && bgmRef.current?.paused) applyMusic(choiceRef.current);
    };
    window.addEventListener('pointerdown', onGesture);
    window.addEventListener('keydown', onGesture);
    return () => {
      ++playbackId.current;
      ++loadId.current;
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, [applyMusic, isObsMode]);

  return {
    bgmRef,
    musicFileRef,
    musicChoice,
    customMusicUrl,
    handleChangeMusic,
    handlePickMusic,
    handleMusicFile,
  };
}
