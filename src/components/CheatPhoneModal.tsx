import React, { useMemo, useState } from 'react';
import { Bike, Car, Delete, Phone, PhoneCall, Sparkles, X } from 'lucide-react';
import { INDIAN_BIKE_CHEATS, type CheatEntry } from '../types/game';
import { sfx } from '../utils/audio';

interface CheatPhoneModalProps {
  isOpen: boolean;
  onClose: () => void;
  onActivateCheat: (entry: CheatEntry) => void;
}

const DIAL_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

export const CheatPhoneModal: React.FC<CheatPhoneModalProps> = ({
  isOpen,
  onClose,
  onActivateCheat,
}) => {
  const [digits, setDigits] = useState('');
  const [tab, setTab] = useState<'dial' | 'codes'>('dial');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const matchedCheat = useMemo(
    () => INDIAN_BIKE_CHEATS.find((c) => c.code === digits) || null,
    [digits]
  );

  if (!isOpen) return null;

  const handleDigit = (d: string) => {
    sfx.playKeypadTone(d);
    setStatusMsg(null);
    setDigits((prev) => (prev.length >= 6 ? prev : prev + d));
  };

  const handleBackspace = () => {
    sfx.playKeypadTone('*');
    setStatusMsg(null);
    setDigits((prev) => prev.slice(0, -1));
  };

  const handleCall = () => {
    if (!matchedCheat) {
      sfx.playBump();
      setStatusMsg(digits ? `Unknown code ${digits} · Check Codes tab` : 'Enter a 4-digit cheat code');
      return;
    }
    sfx.playCheatSuccess();
    onActivateCheat(matchedCheat);
    setDigits('');
    setStatusMsg(null);
    onClose();
  };

  const handleQuickSpawn = (entry: CheatEntry) => {
    sfx.playCheatSuccess();
    onActivateCheat(entry);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-end p-4 sm:p-6 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[330px] rounded-[28px] bg-slate-950 border-2 border-slate-700/80 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Phone Speaker & Header */}
        <div className="px-5 pt-3.5 pb-3 border-b border-white/10 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-amber-400" />
            <span className="font-display text-sm font-bold text-white tracking-wide">
              Cheat Phone
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cheat phone"
            className="min-h-[36px] min-w-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Dialer vs Quick Codes Switch */}
        <div className="px-4 pt-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-900 border border-white/10">
            <button
              type="button"
              onClick={() => setTab('dial')}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'dial' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
              }`}
            >
              Keypad Dialer
            </button>
            <button
              type="button"
              onClick={() => setTab('codes')}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'codes' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
              }`}
            >
              Cheat List
            </button>
          </div>
        </div>

        {tab === 'dial' ? (
          <div className="p-4 flex flex-col gap-3">
            {/* Digital Number Display */}
            <div className="rounded-2xl bg-slate-900 border border-white/10 px-4 py-3 text-center">
              <div className="font-mono-tabular text-2xl font-bold tracking-[0.22em] text-white min-h-[32px]">
                {digits || '----'}
              </div>
              <div className="mt-1 text-xs min-h-[18px] text-amber-400 font-medium truncate">
                {matchedCheat
                  ? matchedCheat.label
                  : statusMsg || 'Dial 4215 Duke · 8000 F1 · 9999 Bullet'}
              </div>
            </div>

            {/* Tactile 3x4 Keypad */}
            <div className="grid grid-cols-3 gap-2">
              {DIAL_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleDigit(key)}
                  className="min-h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-95 border border-white/10 text-lg font-display font-bold text-white transition-transform"
                >
                  {key}
                </button>
              ))}
            </div>

            {/* Call / Backspace Row */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setDigits('');
                  setStatusMsg(null);
                }}
                className="min-h-[48px] rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs font-semibold text-slate-300"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={handleCall}
                className="min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Call</span>
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                aria-label="Delete digit"
                className="min-h-[48px] rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-200 flex items-center justify-center"
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 overflow-y-auto space-y-1.5 flex-1">
            {INDIAN_BIKE_CHEATS.map((entry) => (
              <button
                key={entry.code}
                type="button"
                onClick={() => handleQuickSpawn(entry)}
                className="w-full min-h-[46px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 flex items-center justify-between gap-2 text-left transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {entry.category === 'bike' ? (
                    <Bike className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : entry.category === 'car' ? (
                    <Car className="w-4 h-4 text-sky-400 shrink-0" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                  )}
                  <span className="text-xs font-semibold text-white truncate">{entry.label}</span>
                </div>
                <span className="font-mono-tabular text-xs font-bold text-amber-300 shrink-0">
                  {entry.code}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
