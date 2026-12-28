import { useEffect, useRef, useState } from 'react';

interface RecognitionResult {
  isFinal: boolean;
  [index: number]: { transcript: string };
}

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access was denied. Allow it in your browser’s site settings, or type your answer.',
  'service-not-allowed': 'Your browser has disabled speech recognition. You can type your answer.',
  'audio-capture': 'No working microphone was found. Check your microphone connection and browser settings.',
  'no-speech': 'No speech was detected. Try again when you are ready.',
  network: 'Speech recognition could not reach its service. Check your connection or type your answer.',
  'language-not-supported': 'English speech recognition is unavailable in this browser.',
};

export function VoiceAnswer({ onTranscript, onActivityChange }: {
  onTranscript(text: string): void;
  onActivityChange(active: boolean): void;
}) {
  const [phase, setPhase] = useState<'idle' | 'starting' | 'listening' | 'stopping'>('idle');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const recognition = useRef<Recognition | null>(null);
  const transcriptCallback = useRef(onTranscript);
  transcriptCallback.current = onTranscript;
  const SpeechRecognition = (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition;

  useEffect(() => {
    onActivityChange(phase !== 'idle');
  }, [phase, onActivityChange]);

  useEffect(() => () => {
    const active = recognition.current;
    if (!active) return;
    active.onstart = null;
    active.onresult = null;
    active.onerror = null;
    active.onend = null;
    active.abort();
  }, []);

  function start() {
    if (!SpeechRecognition || recognition.current) return;
    setError('');
    setInterim('');
    let current: Recognition;
    try { current = new SpeechRecognition(); }
    catch {
      setError('Speech recognition could not start. Try again or type your answer.');
      return;
    }
    recognition.current = current;
    current.continuous = true;
    current.interimResults = true;
    current.lang = 'en-US';
    const saved = new Set<number>();
    current.onstart = () => setPhase('listening');
    current.onresult = (event) => {
      const fragments: string[] = [];
      let pending = '';
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index];
        if (result.isFinal) {
          if (!saved.has(index)) {
            saved.add(index);
            fragments.push(result[0].transcript.trim());
          }
        } else pending += result[0].transcript;
      }
      if (fragments.length) transcriptCallback.current(fragments.join(' '));
      setInterim(pending);
    };
    current.onerror = (event) => {
      if (event.error !== 'aborted') setError(ERRORS[event.error] ?? 'Speech recognition stopped. Try again or type your answer.');
      current.onresult = null;
      current.onend = null;
      current.onstart = null;
      current.onerror = null;
      current.abort();
      recognition.current = null;
      setInterim('');
      setPhase('idle');
    };
    current.onend = () => {
      recognition.current = null;
      setInterim('');
      setPhase('idle');
    };
    setPhase('starting');
    try { current.start(); }
    catch {
      recognition.current = null;
      setPhase('idle');
      setError('Speech recognition could not start. Try again or type your answer.');
    }
  }

  return (
    <div className="voice-answer">
      <div className="row">
        <button type="button" disabled={!SpeechRecognition || phase === 'starting' || phase === 'stopping'} aria-pressed={phase !== 'idle'} onClick={() => {
          if (phase === 'listening') {
            setPhase('stopping');
            recognition.current?.stop();
          } else start();
        }}>
          <svg width="16" height="18" viewBox="0 0 16 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <rect x="5" y="1" width="6" height="11" rx="3" />
            <path d="M2 8v1a6 6 0 0 0 12 0V8M8 15v4M4 19h8" />
          </svg>
          {phase === 'starting' ? 'Starting microphone…' : phase === 'stopping' ? 'Finishing transcription…' : phase === 'listening' ? 'Stop microphone' : 'Speak your answer'}
        </button>
        <span role="status" className="small muted">
          {phase === 'listening' ? 'Listening. Stop when you finish, then review your text.' : phase === 'stopping' ? 'Waiting for the last words.' : ''}
        </span>
      </div>
      {!SpeechRecognition ? (
        <p className="small muted">Voice input is unavailable in this browser. Try Chrome with speech recognition enabled, or type your answer.</p>
      ) : <p className="small muted">English dictation. Your browser may send audio to its speech service. Review and edit the transcript before sending your response.</p>}
      {interim && <p className="voice-interim">{interim}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}
