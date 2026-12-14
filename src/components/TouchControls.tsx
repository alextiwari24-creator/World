import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Car,
  ChevronLeft,
  ChevronRight,
  ChevronsUp,
  Crosshair,
  Flame,
  LogOut,
  Megaphone,
  Octagon,
  PackageCheck,
  Phone,
  TrendingUp,
  Zap,
} from 'lucide-react';

export type DriveControlKey = 'left' | 'right' | 'accel' | 'brake';

interface TouchControlsProps {
  onJoystickMove: (vx: number, vy: number) => void;
  onDriveControlChange: (control: DriveControlKey, active: boolean) => void;
  onCameraRotate: (dHeading: number, dPitch: number) => void;
  onJump: () => void;
  onToggleRun: () => void;
  onDash: () => void;
  onAction: () => void;
  onToggleVehicle: () => void;
  onOpenPhone: () => void;
  onWheelieChange: (active: boolean) => void;
  onHorn: () => void;
  isRunning: boolean;
  isRiding: boolean;
  isRidingBike: boolean;
  isWheelie: boolean;
  dashCooldownRatio: number;
  stamina: number;
  nearbyInteractLabel: string | null;
  nearbyVehicleLabel: string | null;
}

interface HoldPadProps {
  ariaLabel: string;
  externalActive?: boolean;
  onActiveChange: (active: boolean) => void;
  className: string;
  children: (isPressed: boolean) => React.ReactNode;
}

const HoldPad: React.FC<HoldPadProps> = ({
  ariaLabel,
  externalActive = false,
  onActiveChange,
  className,
  children,
}) => {
  const pointerIdRef = useRef<number | null>(null);
  const [pointerPressed, setPointerPressed] = useState(false);

  const release = (e?: React.PointerEvent<HTMLButtonElement>) => {
    if (e && pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
    if (pointerIdRef.current !== null) {
      pointerIdRef.current = null;
      setPointerPressed(false);
      onActiveChange(false);
    }
  };

  useEffect(() => {
    return () => {
      if (pointerIdRef.current !== null) {
        pointerIdRef.current = null;
        onActiveChange(false);
      }
    };
  }, [onActiveChange]);

  const active = pointerPressed || externalActive;

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={active}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (pointerIdRef.current !== null) return;
        pointerIdRef.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unsupported
        }
        setPointerPressed(true);
        onActiveChange(true);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        release(e);
      }}
      onPointerCancel={(e) => {
        e.stopPropagation();
        release(e);
      }}
      onLostPointerCapture={() => {
        if (pointerIdRef.current !== null) {
          pointerIdRef.current = null;
          setPointerPressed(false);
          onActiveChange(false);
        }
      }}
      className={className}
    >
      {children(active)}
    </button>
  );
};

export const TouchControls: React.FC<TouchControlsProps> = ({
  onJoystickMove,
  onDriveControlChange,
  onCameraRotate,
  onJump,
  onToggleRun,
  onDash,
  onAction,
  onToggleVehicle,
  onOpenPhone,
  onWheelieChange,
  onHorn,
  isRunning,
  isRiding,
  isRidingBike,
  isWheelie,
  dashCooldownRatio,
  stamina,
  nearbyInteractLabel,
  nearbyVehicleLabel,
}) => {
  // Left Virtual Joystick state (on-foot mode)
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerIdRef = useRef<number | null>(null);
  const [knobPos, setKnobPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [joyActive, setJoyActive] = useState(false);

  // Keyboard visual mirror for driving pedals & side steering points
  const [kbDrive, setKbDrive] = useState<Record<DriveControlKey, boolean>>({
    left: false,
    right: false,
    accel: false,
    brake: false,
  });

  // Right / Open Viewport Camera Drag state
  const camPointerIdRef = useRef<number | null>(null);
  const lastCamPtRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const MAX_RADIUS = 44;

  // Reset driving & joystick inputs cleanly when switching between walking and driving
  useEffect(() => {
    if (!isRiding) {
      onDriveControlChange('left', false);
      onDriveControlChange('right', false);
      onDriveControlChange('accel', false);
      onDriveControlChange('brake', false);
      setKbDrive({ left: false, right: false, accel: false, brake: false });
      return;
    }

    joyPointerIdRef.current = null;
    setJoyActive(false);
    setKnobPos({ x: 0, y: 0 });
    onJoystickMove(0, 0);

    const mapCode = (code: string): DriveControlKey | null => {
      if (code === 'KeyA' || code === 'ArrowLeft') return 'left';
      if (code === 'KeyD' || code === 'ArrowRight') return 'right';
      if (code === 'KeyW' || code === 'ArrowUp') return 'accel';
      if (code === 'KeyS' || code === 'ArrowDown') return 'brake';
      return null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const ctrl = mapCode(e.code);
      if (ctrl) {
        setKbDrive((prev) => (prev[ctrl] ? prev : { ...prev, [ctrl]: true }));
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const ctrl = mapCode(e.code);
      if (ctrl) {
        setKbDrive((prev) => (!prev[ctrl] ? prev : { ...prev, [ctrl]: false }));
      }
    };

    const onBlur = () => {
      setKbDrive({ left: false, right: false, accel: false, brake: false });
      onDriveControlChange('left', false);
      onDriveControlChange('right', false);
      onDriveControlChange('accel', false);
      onDriveControlChange('brake', false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [isRiding, onDriveControlChange, onJoystickMove]);

  const updateJoystick = (clientX: number, clientY: number) => {
    const base = joyBaseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      dx = (dx / dist) * MAX_RADIUS;
      dy = (dy / dist) * MAX_RADIUS;
    }
    setKnobPos({ x: dx, y: dy });
    const nx = dx / MAX_RADIUS;
    const ny = -dy / MAX_RADIUS; // +1 is up (forward)
    const mag = Math.hypot(nx, ny);
    if (mag < 0.14) {
      onJoystickMove(0, 0);
    } else {
      onJoystickMove(nx, ny);
    }
  };

  return (
    <>
      {/* Full-viewport touch/mouse look pad (behind HUD controls) */}
      <div
        className="fixed inset-0 z-20 touch-none cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          if (camPointerIdRef.current !== null) return;
          camPointerIdRef.current = e.pointerId;
          lastCamPtRef.current = { x: e.clientX, y: e.clientY };
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (camPointerIdRef.current !== e.pointerId) return;
          const dx = e.clientX - lastCamPtRef.current.x;
          const dy = e.clientY - lastCamPtRef.current.y;
          lastCamPtRef.current = { x: e.clientX, y: e.clientY };
          onCameraRotate(dx * 0.28, -dy * 0.22);
        }}
        onPointerUp={(e) => {
          if (camPointerIdRef.current === e.pointerId) {
            camPointerIdRef.current = null;
          }
        }}
        onPointerCancel={(e) => {
          if (camPointerIdRef.current === e.pointerId) {
            camPointerIdRef.current = null;
          }
        }}
      />

      {/* BOTTOM-LEFT: PHONE TRIGGER + VIRTUAL JOYSTICK (ON FOOT) OR LEFT/RIGHT STEERING POINTS (DRIVING) */}
      <div className="fixed bottom-4 left-3 sm:bottom-7 sm:left-7 z-30 flex flex-col items-start gap-2.5 pointer-events-auto">
        <button
          type="button"
          onClick={onOpenPhone}
          className="min-h-[42px] px-3.5 py-2 rounded-2xl bg-slate-950/85 hover:bg-slate-900 border border-amber-400/50 text-amber-300 shadow-lg flex items-center gap-2 transition-transform active:scale-95"
        >
          <Phone className="w-4 h-4" />
          <span className="font-display text-xs font-bold uppercase tracking-wider whitespace-nowrap">
            Phone (P)
          </span>
        </button>

        {isRiding ? (
          <div className="flex flex-col items-start gap-2">
            <div className="flex items-center gap-2 sm:gap-3">
              {/* Left Steering Side Point */}
              <HoldPad
                ariaLabel="Steer Left"
                externalActive={kbDrive.left}
                onActiveChange={(active) => onDriveControlChange('left', active)}
                className="touch-none select-none min-w-[64px] min-h-[68px] sm:min-w-[78px] sm:min-h-[78px] rounded-2xl border transition-transform overflow-hidden"
              >
                {(pressed) => (
                  <div
                    className={`w-full h-full min-w-[64px] min-h-[68px] sm:min-w-[78px] sm:min-h-[78px] px-2 flex flex-col items-center justify-center gap-0.5 transition-all ${
                      pressed
                        ? 'bg-amber-400 text-slate-950 scale-95 shadow-lg shadow-amber-500/35'
                        : 'bg-slate-950/85 text-white hover:bg-slate-900 border border-white/20'
                    }`}
                  >
                    <ChevronLeft className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.75]" />
                    <span className="font-display text-[10px] font-bold uppercase tracking-wider">
                      LEFT
                    </span>
                  </div>
                )}
              </HoldPad>

              {/* Right Steering Side Point */}
              <HoldPad
                ariaLabel="Steer Right"
                externalActive={kbDrive.right}
                onActiveChange={(active) => onDriveControlChange('right', active)}
                className="touch-none select-none min-w-[64px] min-h-[68px] sm:min-w-[78px] sm:min-h-[78px] rounded-2xl border transition-transform overflow-hidden"
              >
                {(pressed) => (
                  <div
                    className={`w-full h-full min-w-[64px] min-h-[68px] sm:min-w-[78px] sm:min-h-[78px] px-2 flex flex-col items-center justify-center gap-0.5 transition-all ${
                      pressed
                        ? 'bg-amber-400 text-slate-950 scale-95 shadow-lg shadow-amber-500/35'
                        : 'bg-slate-950/85 text-white hover:bg-slate-900 border border-white/20'
                    }`}
                  >
                    <ChevronRight className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.75]" />
                    <span className="font-display text-[10px] font-bold uppercase tracking-wider">
                      RIGHT
                    </span>
                  </div>
                )}
              </HoldPad>
            </div>
            <span className="text-[11px] font-medium text-slate-300/90 bg-slate-950/75 px-2.5 py-0.5 rounded-md border border-white/10 hidden sm:inline-block">
              Steer: A / D · Accel: W · Brake: S · Wheelie: R
            </span>
          </div>
        ) : (
          <>
            <div
              ref={joyBaseRef}
              role="slider"
              aria-label="Movement joystick"
              aria-valuenow={Math.round(Math.hypot(knobPos.x, knobPos.y))}
              onPointerDown={(e) => {
                e.stopPropagation();
                joyPointerIdRef.current = e.pointerId;
                setJoyActive(true);
                (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                updateJoystick(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (joyPointerIdRef.current !== e.pointerId) return;
                e.stopPropagation();
                updateJoystick(e.clientX, e.clientY);
              }}
              onPointerUp={(e) => {
                if (joyPointerIdRef.current !== e.pointerId) return;
                e.stopPropagation();
                joyPointerIdRef.current = null;
                setJoyActive(false);
                setKnobPos({ x: 0, y: 0 });
                onJoystickMove(0, 0);
              }}
              onPointerCancel={(e) => {
                if (joyPointerIdRef.current !== e.pointerId) return;
                joyPointerIdRef.current = null;
                setJoyActive(false);
                setKnobPos({ x: 0, y: 0 });
                onJoystickMove(0, 0);
              }}
              className={`relative w-[124px] h-[124px] sm:w-[136px] sm:h-[136px] rounded-full touch-none select-none flex items-center justify-center transition-colors ${
                joyActive
                  ? 'bg-slate-900/65 border-2 border-amber-400/80'
                  : 'bg-slate-950/50 border border-white/25'
              }`}
            >
              {/* Directional crosshairs */}
              <div className="absolute inset-3 rounded-full border border-dashed border-white/15 pointer-events-none" />
              <ArrowUp className="w-3.5 h-3.5 text-white/40 absolute top-2 pointer-events-none" />

              {/* Joystick Puck */}
              <div
                style={{
                  transform: `translate(${knobPos.x}px, ${knobPos.y}px)`,
                }}
                className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full shadow-lg pointer-events-none flex items-center justify-center border ${
                  joyActive
                    ? 'bg-amber-400 border-amber-200 text-slate-950'
                    : 'bg-slate-200/90 border-white text-slate-900'
                }`}
              >
                <div className="w-4 h-4 rounded-full border-2 border-current opacity-50" />
              </div>
            </div>
            <span className="text-[11px] font-medium text-slate-300/90 bg-slate-950/75 px-2.5 py-0.5 rounded-md border border-white/10 hidden sm:inline-block">
              Move: Joystick / WASD · Bike: F · Phone: P
            </span>
          </>
        )}
      </div>

      {/* BOTTOM-RIGHT: BRAKE & ACCELERATE PEDALS (WHEN DRIVING) OR ON-FOOT ACTIONS */}
      <div className="fixed bottom-4 right-3 sm:bottom-7 sm:right-7 z-30 flex flex-col items-end gap-2.5 pointer-events-auto">
        {/* Nearby Loot/Tag chip when driving */}
        {isRiding && nearbyInteractLabel && (
          <button
            type="button"
            onClick={onAction}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-500 border border-emerald-200 text-slate-950 shadow-lg flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-wider active:scale-95"
          >
            <PackageCheck className="w-4 h-4" />
            <span>{nearbyInteractLabel}</span>
          </button>
        )}

        {/* Stamina / Nitro Micro-Bar */}
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-white/15 text-[11px] text-slate-200">
          <span className="font-display font-semibold text-amber-300">
            {isRiding ? 'NITRO' : 'STAMINA'}
          </span>
          <div className="w-16 sm:w-20 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-100 ${isRiding ? 'bg-amber-400' : 'bg-sky-400'}`}
              style={{ width: `${Math.round(stamina)}%` }}
            />
          </div>
          <span className="font-mono-tabular w-7 text-right">{Math.round(stamina)}</span>
        </div>

        {isRiding ? (
          <div className="flex flex-col items-end gap-2">
            {/* Compact Vehicle Utility Row */}
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={onToggleVehicle}
                className="min-h-[44px] min-w-[54px] sm:min-h-[48px] sm:min-w-[64px] px-2 rounded-xl border bg-rose-500 border-rose-200 text-white shadow-lg shadow-rose-500/25 flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95"
              >
                <LogOut className="w-4 h-4" />
                <span className="text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider whitespace-nowrap">
                  EXIT (F)
                </span>
              </button>

              {isRidingBike ? (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onWheelieChange(true);
                  }}
                  onPointerUp={() => onWheelieChange(false)}
                  onPointerLeave={() => onWheelieChange(false)}
                  onPointerCancel={() => onWheelieChange(false)}
                  className={`min-h-[44px] min-w-[54px] sm:min-h-[48px] sm:min-w-[64px] px-2 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 touch-none ${
                    isWheelie
                      ? 'bg-orange-500 border-orange-200 text-slate-950 shadow-lg shadow-orange-500/30'
                      : 'bg-slate-950/80 border-orange-400/45 text-orange-300 hover:bg-slate-900'
                  }`}
                >
                  <TrendingUp className="w-4 h-4" />
                  <span className="text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider whitespace-nowrap">
                    WHEELIE
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onHorn}
                  className="min-h-[44px] min-w-[54px] sm:min-h-[48px] sm:min-w-[64px] px-2 rounded-xl border bg-slate-950/80 border-amber-400/40 text-amber-300 hover:bg-slate-900 flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95"
                >
                  <Megaphone className="w-4 h-4" />
                  <span className="text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider whitespace-nowrap">
                    HORN (H)
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onDash}
                disabled={dashCooldownRatio > 0}
                className={`relative min-h-[44px] min-w-[54px] sm:min-h-[48px] sm:min-w-[64px] px-2 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 overflow-hidden ${
                  dashCooldownRatio > 0
                    ? 'bg-slate-950/60 border-white/10 text-slate-400 cursor-not-allowed'
                    : 'bg-slate-950/80 border-sky-400/50 text-sky-300 hover:bg-slate-900'
                }`}
              >
                {dashCooldownRatio > 0 && (
                  <div
                    className="absolute inset-x-0 bottom-0 bg-sky-500/20 pointer-events-none"
                    style={{ height: `${Math.round(dashCooldownRatio * 100)}%` }}
                  />
                )}
                <Zap className="w-4 h-4" />
                <span className="text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider whitespace-nowrap">
                  NITRO (C)
                </span>
              </button>
            </div>

            {/* Primary Driving Pedals Row: [TURBO/HOP] + [BRAKE] + [ACCELERATE] */}
            <div className="flex items-end gap-1.5 sm:gap-2">
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={onToggleRun}
                  aria-pressed={isRunning}
                  className={`min-h-[36px] min-w-[52px] sm:min-h-[40px] sm:min-w-[60px] px-2 rounded-xl border flex items-center justify-center gap-1 transition-transform active:scale-95 ${
                    isRunning
                      ? 'bg-amber-500 border-amber-200 text-slate-950 shadow-md shadow-amber-500/25'
                      : 'bg-slate-950/80 border-white/20 text-white hover:bg-slate-900'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span className="text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider">
                    {isRunning ? 'TURBO' : 'SPORT'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onJump}
                  className="min-h-[40px] min-w-[52px] sm:min-h-[44px] sm:min-w-[60px] rounded-xl bg-white/95 hover:bg-white text-slate-950 border border-amber-400 shadow-lg flex items-center justify-center gap-1 transition-transform active:scale-95"
                >
                  <ArrowUp className="w-4 h-4 stroke-[2.5]" />
                  <span className="text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider">
                    HOP
                  </span>
                </button>
              </div>

              {/* BRAKE / REVERSE PEDAL */}
              <HoldPad
                ariaLabel="Brake and Reverse"
                externalActive={kbDrive.brake}
                onActiveChange={(active) => onDriveControlChange('brake', active)}
                className="touch-none select-none min-w-[62px] min-h-[78px] sm:min-w-[74px] sm:min-h-[88px] rounded-2xl overflow-hidden transition-transform"
              >
                {(pressed) => (
                  <div
                    className={`w-full h-full min-w-[62px] min-h-[78px] sm:min-w-[74px] sm:min-h-[88px] px-2 py-2 flex flex-col items-center justify-between border rounded-2xl transition-all ${
                      pressed
                        ? 'bg-rose-500 border-rose-200 text-white scale-95 shadow-lg shadow-rose-500/35'
                        : 'bg-slate-950/85 border-rose-400/55 text-rose-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="w-8 h-1 rounded-full bg-current opacity-40" />
                    <Octagon className="w-6 h-6 sm:w-7 sm:h-7" />
                    <div className="flex flex-col items-center leading-none">
                      <span className="font-display text-[10px] sm:text-[11px] font-bold uppercase tracking-wider">
                        BRAKE
                      </span>
                      <span className="text-[8px] opacity-75 uppercase tracking-wider mt-0.5">
                        REV (S)
                      </span>
                    </div>
                  </div>
                )}
              </HoldPad>

              {/* ACCELERATE (GAS) PEDAL */}
              <HoldPad
                ariaLabel="Accelerate"
                externalActive={kbDrive.accel}
                onActiveChange={(active) => onDriveControlChange('accel', active)}
                className="touch-none select-none min-w-[68px] min-h-[86px] sm:min-w-[82px] sm:min-h-[98px] rounded-2xl overflow-hidden transition-transform"
              >
                {(pressed) => (
                  <div
                    className={`w-full h-full min-w-[68px] min-h-[86px] sm:min-w-[82px] sm:min-h-[98px] px-2 py-2 flex flex-col items-center justify-between border rounded-2xl transition-all ${
                      pressed
                        ? 'bg-emerald-400 border-emerald-100 text-slate-950 scale-95 shadow-lg shadow-emerald-500/35'
                        : 'bg-slate-950/85 border-emerald-400/60 text-emerald-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="w-9 h-1 rounded-full bg-current opacity-45" />
                    <ChevronsUp className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.5]" />
                    <div className="flex flex-col items-center leading-none">
                      <span className="font-display text-[10px] sm:text-[11px] font-bold uppercase tracking-wider">
                        ACCEL
                      </span>
                      <span className="text-[8px] opacity-75 uppercase tracking-wider mt-0.5">
                        GAS (W)
                      </span>
                    </div>
                  </div>
                )}
              </HoldPad>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2 items-end">
            {/* Ride / Summon Duke Bike Button */}
            <button
              type="button"
              onClick={onToggleVehicle}
              className={`min-h-[54px] min-w-[54px] sm:min-h-[60px] sm:min-w-[64px] px-2.5 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 ${
                nearbyVehicleLabel
                  ? 'bg-amber-500 border-amber-200 text-slate-950 shadow-lg shadow-amber-500/30'
                  : 'bg-slate-950/75 border-amber-400/40 text-amber-300 hover:bg-slate-900'
              }`}
            >
              <Car className="w-5 h-5" />
              <span className="text-[10px] font-display font-bold uppercase tracking-wider whitespace-nowrap">
                {nearbyVehicleLabel ? 'RIDE (F)' : 'BIKE (F)'}
              </span>
            </button>

            {/* Action / Loot / Tag Button */}
            <button
              type="button"
              onClick={onAction}
              className={`min-h-[54px] min-w-[54px] sm:min-h-[60px] sm:min-w-[60px] px-2.5 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 ${
                nearbyInteractLabel
                  ? 'bg-emerald-500 border-emerald-200 text-slate-950 shadow-lg shadow-emerald-500/30'
                  : 'bg-slate-950/75 border-white/20 text-slate-200 hover:bg-slate-900'
              }`}
            >
              {nearbyInteractLabel ? (
                <PackageCheck className="w-5 h-5" />
              ) : (
                <Crosshair className="w-5 h-5" />
              )}
              <span className="text-[10px] font-display font-bold uppercase tracking-wider whitespace-nowrap">
                {nearbyInteractLabel || 'TAG (E)'}
              </span>
            </button>

            {/* Dash Button */}
            <button
              type="button"
              onClick={onDash}
              disabled={dashCooldownRatio > 0}
              className={`relative min-h-[54px] min-w-[54px] sm:min-h-[60px] sm:min-w-[60px] px-2.5 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 overflow-hidden ${
                dashCooldownRatio > 0
                  ? 'bg-slate-950/60 border-white/10 text-slate-400 cursor-not-allowed'
                  : 'bg-slate-950/75 border-sky-400/50 text-sky-300 hover:bg-slate-900'
              }`}
            >
              {dashCooldownRatio > 0 && (
                <div
                  className="absolute inset-x-0 bottom-0 bg-sky-500/20 pointer-events-none"
                  style={{ height: `${Math.round(dashCooldownRatio * 100)}%` }}
                />
              )}
              <Zap className="w-5 h-5" />
              <span className="text-[10px] font-display font-bold uppercase tracking-wider whitespace-nowrap">
                DASH (C)
              </span>
            </button>

            <div />

            {/* Run / Sprint Button */}
            <button
              type="button"
              onClick={onToggleRun}
              aria-pressed={isRunning}
              className={`min-h-[56px] min-w-[56px] sm:min-h-[62px] sm:min-w-[62px] px-2.5 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 ${
                isRunning
                  ? 'bg-amber-500 border-amber-200 text-slate-950 shadow-lg shadow-amber-500/30'
                  : 'bg-slate-950/75 border-white/25 text-white hover:bg-slate-900'
              }`}
            >
              <Flame className="w-5 h-5" />
              <span className="text-[10px] font-display font-bold uppercase tracking-wider whitespace-nowrap">
                {isRunning ? 'RUNNING' : 'RUN'}
              </span>
            </button>

            {/* Primary Jump Button */}
            <button
              type="button"
              onClick={onJump}
              className="min-h-[64px] min-w-[64px] sm:min-h-[70px] sm:min-w-[70px] rounded-full bg-white/95 hover:bg-white text-slate-950 border-2 border-amber-400 shadow-xl flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 justify-self-center"
            >
              <ArrowUp className="w-6 h-6 stroke-[2.5]" />
              <span className="text-[10px] font-display font-bold uppercase tracking-wider whitespace-nowrap">
                JUMP
              </span>
            </button>
          </div>
        )}
      </div>
    </>
  );
};
