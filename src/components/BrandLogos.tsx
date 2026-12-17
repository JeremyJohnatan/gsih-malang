import React from 'react';
import type { LayoutType } from '../types/booking.ts';

export function GarudaSparkLogo({ className = 'h-9' }: { className?: string }) {
  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-9 w-9 shrink-0"
        aria-hidden="true"
      >
        <rect width="40" height="40" rx="10" fill="rgba(255,255,255,0.16)" />
        <path
          d="M21.5 7L12 22.5H19.5L17.5 33L28 17.5H20.5L21.5 7Z"
          fill="#ECBC1E"
        />
        <path
          d="M9 13.5C11.5 10.5 15 9 18 9M31 26.5C28.5 29.5 25 31 22 31"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <div className="leading-tight text-left">
        <div className="font-display text-base font-bold tracking-tight text-white">
          GARUDA SPARK
        </div>
        <div className="text-[11px] font-medium text-sky-100">
          Innovation Hub Malang
        </div>
      </div>
    </div>
  );
}

export function MalangCreativeCenterLogo({
  className = 'h-9',
  darkText = false,
}: {
  className?: string;
  darkText?: boolean;
}) {
  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-9 w-9 shrink-0"
        aria-hidden="true"
      >
        <rect
          width="40"
          height="40"
          rx="10"
          fill={darkText ? '#E0F2FE' : 'rgba(255,255,255,0.16)'}
        />
        <path
          d="M9 28V12L15.5 20L20 14L24.5 20L31 12V28"
          stroke={darkText ? '#006DB0' : '#FFFFFF'}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="20" cy="26" r="2.2" fill="#ECBC1E" />
      </svg>
      <div className="leading-tight text-left">
        <div
          className={`font-display text-base font-bold tracking-tight ${
            darkText ? 'text-slate-900' : 'text-white'
          }`}
        >
          MALANG CREATIVE
        </div>
        <div
          className={`text-[11px] font-medium ${
            darkText ? 'text-slate-600' : 'text-sky-100'
          }`}
        >
          Center Ecosystem
        </div>
      </div>
    </div>
  );
}

export function LayoutSchematicIcon({ layout }: { layout: LayoutType }) {
  if (layout === 'Classroom (meja & kursi)') {
    return (
      <svg viewBox="0 0 64 44" fill="none" className="h-10 w-14 shrink-0" aria-hidden="true">
        <rect x="18" y="3" width="28" height="4" rx="1.5" fill="#006DB0" />
        <rect x="8" y="13" width="20" height="4" rx="1" fill="#94A3B8" />
        <rect x="36" y="13" width="20" height="4" rx="1" fill="#94A3B8" />
        <rect x="8" y="24" width="20" height="4" rx="1" fill="#94A3B8" />
        <rect x="36" y="24" width="20" height="4" rx="1" fill="#94A3B8" />
        <rect x="8" y="35" width="20" height="4" rx="1" fill="#94A3B8" />
        <rect x="36" y="35" width="20" height="4" rx="1" fill="#94A3B8" />
      </svg>
    );
  }
  if (layout === 'U shape (meja & kursi)') {
    return (
      <svg viewBox="0 0 64 44" fill="none" className="h-10 w-14 shrink-0" aria-hidden="true">
        <rect x="18" y="3" width="28" height="4" rx="1.5" fill="#006DB0" />
        <path
          d="M14 13V34C14 36.2 15.8 38 18 38H46C48.2 38 50 36.2 50 34V13"
          stroke="#64748B"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <circle cx="9" cy="18" r="2" fill="#00ADE5" />
        <circle cx="9" cy="27" r="2" fill="#00ADE5" />
        <circle cx="55" cy="18" r="2" fill="#00ADE5" />
        <circle cx="55" cy="27" r="2" fill="#00ADE5" />
        <circle cx="24" cy="42" r="2" fill="#00ADE5" />
        <circle cx="32" cy="42" r="2" fill="#00ADE5" />
        <circle cx="40" cy="42" r="2" fill="#00ADE5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 44" fill="none" className="h-10 w-14 shrink-0" aria-hidden="true">
      <rect x="18" y="3" width="28" height="4" rx="1.5" fill="#006DB0" />
      {[14, 24, 34].map((y) =>
        [12, 22, 32, 42, 52].map((x) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="2.5" fill="#64748B" />
        )),
      )}
    </svg>
  );
}
