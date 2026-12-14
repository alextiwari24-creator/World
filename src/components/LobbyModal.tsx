import React from 'react';
import { Cloud, Globe, LogIn, LogOut, MapPin, Play, RefreshCw, Trophy, Users, Wifi, WifiOff } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  INDIAN_CITY_PRESETS,
  OPERATOR_SKINS,
  type GameMode,
  type OperatorSkin,
} from '../types/game';
import type { LeaderboardEntryRecord } from '../firebase';

interface LobbyModalProps {
  isOpen: boolean;
  gameMode: GameMode;
  playerName: string;
  roomCode: string;
  selectedSkin: OperatorSkin;
  wsConnected: boolean;
  authReady: boolean;
  firebaseUser: User | null;
  cloudBestScore: number;
  isSyncingCloud: boolean;
  leaderboard: LeaderboardEntryRecord[];
  onChangeGameMode: (mode: GameMode) => void;
  onChangeName: (name: string) => void;
  onChangeRoomCode: (code: string) => void;
  onSelectSkin: (skin: OperatorSkin) => void;
  onStartPlay: () => void;
  onOpenMapSearch: () => void;
  onQuickDrop: (lat: number, lng: number, label: string) => void;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  onSyncCloudNow: () => void;
}

export const LobbyModal: React.FC<LobbyModalProps> = ({
  isOpen,
  gameMode,
  playerName,
  roomCode,
  selectedSkin,
  wsConnected,
  authReady,
  firebaseUser,
  cloudBestScore,
  isSyncingCloud,
  leaderboard,
  onChangeGameMode,
  onChangeName,
  onChangeRoomCode,
  onSelectSkin,
  onStartPlay,
  onOpenMapSearch,
  onQuickDrop,
  onGoogleSignIn,
  onSignOut,
  onSyncCloudNow,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/88 flex items-center justify-center p-4 pointer-events-auto overflow-y-auto">
      <div className="w-full max-w-4xl rounded-2xl bg-slate-900 border border-white/15 shadow-2xl overflow-hidden my-auto max-h-[94vh] overflow-y-auto">
        <div className="grid grid-cols-1 md:grid-cols-12">
          {/* Left Briefing Column */}
          <div className="md:col-span-5 bg-slate-950 p-6 flex flex-col justify-between border-b md:border-b-0 md:border-r border-white/10">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Indian Bike 3D World
              </h1>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                Ride Duke 390, Bullet 350, Hayabusa, Auto-Rickshaw, Black Thar 4x4, and Formula 1 Car on real-world 360° streets and 3D stunt ramps—solo or live multiplayer.
              </p>

              {/* Quick Indian Cities */}
              <div className="mt-4">
                <div className="text-xs font-semibold text-slate-400 mb-2">Quick City Drop</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {INDIAN_CITY_PRESETS.slice(0, 4).map((city) => (
                    <button
                      key={city.label}
                      type="button"
                      onClick={() => {
                        onQuickDrop(city.lat, city.lng, city.label);
                        onStartPlay();
                      }}
                      className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-left flex items-center gap-1.5 transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="text-xs font-medium text-slate-100 truncate">{city.label.split(' ')[0]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Firebase Cloud Save & Top Riders */}
              <div className="mt-5 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                    <Cloud className="w-3.5 h-3.5 text-sky-400" />
                    <span>Cloud Save & Rankings</span>
                  </div>
                  {firebaseUser && (
                    <span className="text-xs text-slate-400 font-mono-tabular">
                      Best {cloudBestScore}
                    </span>
                  )}
                </div>

                {firebaseUser ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                      <span className="truncate font-medium text-white">
                        {firebaseUser.displayName || playerName}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={onSyncCloudNow}
                          disabled={isSyncingCloud}
                          className="min-h-[34px] px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-sky-300 font-medium flex items-center gap-1 whitespace-nowrap"
                        >
                          <RefreshCw className={`w-3 h-3 ${isSyncingCloud ? 'animate-spin' : ''}`} />
                          <span>{isSyncingCloud ? 'Saving...' : 'Sync'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={onSignOut}
                          className="min-h-[34px] px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-300 font-medium flex items-center gap-1 whitespace-nowrap"
                        >
                          <LogOut className="w-3 h-3" />
                          <span>Sign out</span>
                        </button>
                      </div>
                    </div>

                    {leaderboard.length > 0 && (
                      <div className="space-y-1 pt-1">
                        {leaderboard.slice(0, 4).map((entry, idx) => (
                          <div
                            key={entry.ownerId}
                            className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-white/5 last:border-b-0"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-mono-tabular text-amber-400 w-4 shrink-0">
                                {idx + 1}.
                              </span>
                              <span className="text-slate-100 font-medium truncate">
                                {entry.displayName}
                              </span>
                              <span className="text-slate-500" aria-hidden="true">·</span>
                              <span className="text-slate-400 truncate">
                                {entry.cityLabel.split(' ')[0]}
                              </span>
                            </div>
                            <span className="font-mono-tabular font-semibold text-amber-300 shrink-0 flex items-center gap-1">
                              {idx === 0 && <Trophy className="w-3 h-3 text-amber-400" />}
                              {entry.bestScore}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!authReady}
                    onClick={onGoogleSignIn}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    <LogIn className="w-3.5 h-3.5 text-sky-400" />
                    <span>{authReady ? 'Sign in with Google' : 'Connecting...'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="mt-5 space-y-2 text-xs text-slate-300">
              <div className="flex items-center justify-between py-1.5 border-b border-white/10">
                <span className="text-slate-400">Ride & Wheelie</span>
                <span className="font-medium text-white">WASD · R Wheelie · C Nitro</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-white/10">
                <span className="text-slate-400">Cheat Phone (P)</span>
                <span className="font-medium text-amber-300 font-mono-tabular">4215 · 8000 · 9999 · 7000</span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-slate-400">Map & 3D View</span>
                <span className="font-medium text-white">Top-Left Radar (M) · 3D (V)</span>
              </div>
            </div>
          </div>

          {/* Right Mode & Operator Setup */}
          <div className="md:col-span-7 p-6 space-y-5">
            {/* Offline vs Online Mode Switcher */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                Play Mode
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onChangeGameMode('offline')}
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                    gameMode === 'offline'
                      ? 'bg-amber-500/15 border-amber-400 text-white'
                      : 'bg-slate-950/60 border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold">Offline Free Roam</div>
                    <div className="text-[11px] text-slate-400">Solo + Stunt Riders</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onChangeGameMode('online')}
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                    gameMode === 'online'
                      ? 'bg-sky-500/15 border-sky-400 text-white'
                      : 'bg-slate-950/60 border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <Wifi className="w-4 h-4 text-sky-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold">Multiplayer Online</div>
                    <div className="text-[11px] text-slate-400">
                      {wsConnected ? 'Live Server Ready' : 'Real-Time Rooms'}
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* Callsign & Room Code */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="callsign-input" className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Rider Name
                </label>
                <input
                  id="callsign-input"
                  type="text"
                  maxLength={24}
                  value={playerName}
                  onChange={(e) => onChangeName(e.target.value)}
                  placeholder="Rohan"
                  className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              {gameMode === 'online' && (
                <div>
                  <label htmlFor="room-input" className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Squad Room Code
                  </label>
                  <div className="relative">
                    <Users className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="room-input"
                      type="text"
                      maxLength={16}
                      value={roomCode}
                      onChange={(e) => onChangeRoomCode(e.target.value.toUpperCase())}
                      placeholder="INDIA-1"
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-950 border border-white/15 text-sm font-mono-tabular text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Skin Swatches */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                Rider Style
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {OPERATOR_SKINS.map((skin) => (
                  <button
                    key={skin.id}
                    type="button"
                    onClick={() => onSelectSkin(skin)}
                    className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors ${
                      selectedSkin.id === skin.id
                        ? 'bg-slate-800 border-white text-white'
                        : 'bg-slate-950/60 border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/40"
                      style={{ backgroundColor: skin.color }}
                    />
                    <span className="truncate">{skin.name.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Launch Buttons */}
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onStartPlay}
                className="flex-1 min-h-[46px] px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Ride Now</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onStartPlay();
                  onOpenMapSearch();
                }}
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
              >
                <Globe className="w-4 h-4 text-sky-400" />
                <span>Search Location</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

