import React, { useState } from 'react';
import type { GameId } from '../../shared/types.js';

export const GameCardVisual: React.FC<{ gameId: GameId }> = ({ gameId }) => {
  if (gameId === 'table-tennis') {
    return (
      <div className="game-mini-stage" aria-hidden="true">
        <svg viewBox="0 0 220 96" className="game-mini-svg">
          {/* Table surface */}
          <rect x="22" y="18" width="176" height="60" rx="8" fill="rgba(0,240,255,0.06)" stroke="rgba(0,240,255,0.45)" strokeWidth="1.5" />
          {/* Net */}
          <line x1="110" y1="16" x2="110" y2="80" stroke="#ff2bd6" strokeWidth="2" strokeDasharray="3 3" />
          {/* Left & right animated paddles */}
          <rect x="30" y="34" width="6" height="24" rx="3" fill="#00f0ff" className="anim-tt-paddle-l" />
          <rect x="184" y="38" width="6" height="24" rx="3" fill="#ff2bd6" className="anim-tt-paddle-r" />
          {/* Rallying ball */}
          <circle cx="110" cy="48" r="5" fill="#ffffff" className="anim-tt-ball" />
        </svg>
      </div>
    );
  }

  if (gameId === 'air-hockey') {
    return (
      <div className="game-mini-stage" aria-hidden="true">
        <svg viewBox="0 0 220 96" className="game-mini-svg">
          <rect x="20" y="14" width="180" height="68" rx="14" fill="rgba(255,43,214,0.05)" stroke="rgba(255,43,214,0.45)" strokeWidth="1.5" />
          <line x1="110" y1="14" x2="110" y2="82" stroke="rgba(0,240,255,0.35)" strokeWidth="1.5" />
          <circle cx="110" cy="48" r="14" fill="none" stroke="rgba(0,240,255,0.35)" strokeWidth="1.5" />
          {/* Goals */}
          <line x1="20" y1="34" x2="20" y2="62" stroke="#00f0ff" strokeWidth="3.5" />
          <line x1="200" y1="34" x2="200" y2="62" stroke="#ff2bd6" strokeWidth="3.5" />
          {/* Mallets & puck */}
          <circle cx="48" cy="48" r="8" fill="#0b1530" stroke="#00f0ff" strokeWidth="2.5" className="anim-ah-mallet-l" />
          <circle cx="172" cy="48" r="8" fill="#1d0b2c" stroke="#ff2bd6" strokeWidth="2.5" className="anim-ah-mallet-r" />
          <circle cx="110" cy="48" r="5.5" fill="#ffffff" className="anim-ah-puck" />
        </svg>
      </div>
    );
  }

  return (
    <div className="game-mini-stage" aria-hidden="true">
      <svg viewBox="0 0 220 96" className="game-mini-svg">
        {/* Perspective lane */}
        <polygon points="34,82 186,82 152,14 68,14" fill="rgba(123,97,255,0.08)" stroke="rgba(123,97,255,0.45)" strokeWidth="1.5" />
        {/* Pins triangle */}
        <g className="anim-bowl-pins">
          <circle cx="110" cy="24" r="3.2" fill="#f3f7ff" />
          <circle cx="102" cy="29" r="3.2" fill="#f3f7ff" />
          <circle cx="118" cy="29" r="3.2" fill="#f3f7ff" />
          <circle cx="94" cy="34" r="3.2" fill="#ff2bd6" />
          <circle cx="110" cy="34" r="3.2" fill="#f3f7ff" />
          <circle cx="126" cy="34" r="3.2" fill="#ff2bd6" />
        </g>
        {/* Rolling ball */}
        <circle cx="110" cy="70" r="7.5" fill="#00f0ff" className="anim-bowl-ball" />
      </svg>
    </div>
  );
};

interface InteractiveTiltCardProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  accent?: 'cyan' | 'magenta' | 'violet';
  delayIndex?: number;
}

export const InteractiveTiltCard: React.FC<InteractiveTiltCardProps> = ({
  accent = 'cyan',
  delayIndex = 0,
  className = '',
  style,
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}) => {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });

  const handleMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 9,
      ry: (px - 0.5) * 11,
      gx: px * 100,
      gy: py * 100,
    });
    onPointerMove?.(e);
  };

  const handleLeave = (e: React.PointerEvent<HTMLButtonElement>) => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });
    onPointerLeave?.(e);
  };

  const glowColor =
    accent === 'magenta'
      ? 'rgba(255, 43, 214, 0.22)'
      : accent === 'violet'
      ? 'rgba(123, 97, 255, 0.24)'
      : 'rgba(0, 240, 255, 0.22)';

  return (
    <button
      {...rest}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      className={`tilt-card stagger-in ${className}`}
      style={{
        ...style,
        animationDelay: `${delayIndex * 75}ms`,
        transform: `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        backgroundImage: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, ${glowColor}, transparent 60%)`,
      }}
    >
      {children}
    </button>
  );
};
