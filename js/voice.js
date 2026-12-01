// 主審報分：用瀏覽器內建的語音合成（speechSynthesis），不用音檔
// 術語照使用者決定用英文
import { other } from './rules.js';

const CALLS = ['love', 'fifteen', 'thirty', 'forty'];

// 這一分打完之後主審要報的比分（m = 比賽狀態，names = { near, far } 球員名字）
// events = 這一分造成的事件（game / set / match / tiebreak）
export function scoreCall(m, events, names, server) {
  const match = events.find((e) => e.type === 'match');
  if (match) return `Game, set and match, ${names[match.winner]}`;
  const set = events.find((e) => e.type === 'set');
  if (set) return `Game and set, ${names[set.winner]}`;
  const game = events.find((e) => e.type === 'game');
  if (game) return `Game, ${names[game.winner]}`;
  if (m.tiebreak) {
    const a = m.points[server], b = m.points[other(server)];
    return a === b ? `${a} all` : `${a}, ${b}`;
  }
  const s = m.points[server], r = m.points[other(server)];
  if (s >= 3 && r >= 3) {
    if (s === r) return 'Deuce';
    return `Advantage, ${names[s > r ? server : other(server)]}`;
  }
  if (s === r) return `${CALLS[s]} all`;
  return `${CALLS[s]}, ${CALLS[r]}`;
}

// 一分結束當下的判決喊聲
export function rallyCall(e) {
  if (e.kind === 'let') return 'Let';
  if (e.kind === 'fault') return e.serveNumber === 2 ? 'Double fault' : 'Fault';
  if (e.reason === 'out') return 'Out';
  return null;
}

export function createVoice() {
  const synth = globalThis.speechSynthesis;
  let voice = null;
  const pickVoice = () => {
    const voices = synth?.getVoices() || [];
    voice = voices.find((v) => v.lang === 'en-GB') || voices.find((v) => v.lang?.startsWith('en')) || null;
  };
  if (synth) {
    pickVoice();
    synth.addEventListener?.('voiceschanged', pickVoice);
  }
  return {
    // volume：0 ~ 1
    say(text, volume = 1) {
      if (!synth || !text || volume <= 0) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || 'en-GB';
      u.volume = volume;
      u.rate = 1.05;
      synth.speak(u);
    },
    stop() { synth?.cancel(); },
  };
}
