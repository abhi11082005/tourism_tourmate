import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';

const EMPTY = [];
export function useWishlist() {
  const qc = useQueryClient();
  const { user, isGuest } = useAuth();
  const account = user?.id ?? null;
  const key = useMemo(() => ['wishlist', account], [account]);
  const [pendingId, setPendingId] = useState(null);
  const [notice, setNotice] = useState(null);
  const busy = useRef(false);
  const timer = useRef(null);
  const flash = useCallback(message => {
    setNotice(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(null), 4500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const list = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.wishlist(signal),
    enabled: !isGuest && Boolean(account),
    staleTime: 60_000,
  });
  const items = list.data?.items ?? EMPTY;
  const savedIds = useMemo(() => new Set(items.map(t => t.id)), [items]);
  const mutation = useMutation({
    mutationFn: ({ tourId, saved }) => api.setWishlist(tourId, saved),
    onSuccess: (_result, { tourId, saved }) => {
      if (!saved) qc.setQueryData(key, old => old ? { ...old, items: old.items.filter(t => t.id !== tourId) } : old);
    },
    onSettled: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: key, exact: true }), qc.invalidateQueries({ queryKey: ['summary'] })]);
    },
  });
  const setSaved = useCallback(async (tourId, saved) => {
    if (isGuest || !account) { flash('Sign in to save tours.'); return false; }
    if (busy.current) return false;
    busy.current = true;
    setPendingId(tourId);
    setNotice(null);
    try {
      await mutation.mutateAsync({ tourId, saved });
      return true;
    } catch (err) {
      flash(err?.status === 401 ? 'Sign in to save tours.' : 'Could not update saved tours. Try again.');
      return false;
    } finally {
      busy.current = false;
      setPendingId(null);
    }
  }, [account, isGuest, flash, mutation.mutateAsync]);
  const toggle = useCallback(tourId => {
    if (!isGuest && !list.isSuccess) { flash('Saved tours are loading or unavailable. Try again.'); return; }
    return setSaved(tourId, !savedIds.has(tourId));
  }, [isGuest, list.isSuccess, flash, savedIds, setSaved]);
  return { list, items, savedIds, pendingId, toggle, setSaved, notice };
}
