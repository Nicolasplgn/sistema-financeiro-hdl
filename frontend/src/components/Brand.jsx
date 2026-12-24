// Nome e marca do sistema. Para trocar o nome, mude aqui, em index.html e no README.
import React from 'react';
import { cx } from '../utils/cx';

export const BrandMark = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
    <clipPath id="marca"><rect width="32" height="32" rx="7" /></clipPath>
    <g clipPath="url(#marca)">
      <rect width="5" height="32" fill="#e0a21b" />
      <rect x="6.5" width="8" height="32" fill="#4a93e0" />
      <rect x="16" width="6.5" height="32" fill="#9a7be6" />
      <rect x="24" width="8" height="32" fill="#25a877" />
    </g>
  </svg>
);

const Brand = ({ compact = false, className = 'text-[20px]' }) => (
  <span className={cx('inline-flex items-center gap-2.5 text-white font-bold leading-none whitespace-nowrap', className)}>
    <BrandMark />
    {compact ? <span className="sr-only">Razão Clara</span> : 'Razão Clara'}
  </span>
);

export default Brand;
