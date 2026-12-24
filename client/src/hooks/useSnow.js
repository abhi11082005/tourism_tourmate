import { useCallback, useState } from 'react';

const KEY = 'tm-snow';

// Snow on/off, remembered per device. Default: on.
export function useSnow() {
  const [enabled, setEnabled] = useState(() => {
    try {
      return localStorage.getItem(KEY) !== 'off';
    } catch {
      return true;
    }
  });

  const toggle = useCallback(() => {
    setEnabled((on) => {
      try {
        localStorage.setItem(KEY, on ? 'off' : 'on');
      } catch {
        /* storage blocked: the choice lasts for this visit only */
      }
      return !on;
    });
  }, []);

  return { enabled, toggle };
}

// Winter window: 15 December to 5 January.
export function isSnowSeason(date = new Date()) {
  const m = date.getMonth();
  const d = date.getDate();
  return (m === 11 && d >= 15) || (m === 0 && d <= 5);
}
