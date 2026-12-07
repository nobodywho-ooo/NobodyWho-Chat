import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { KeyboardController } from 'react-native-keyboard-controller';
import { useStableCallback } from 'hooks';

const SEND_FALLBACK_MS = 500;

interface PendingSend {
  inputBarCollapseStarted: boolean;
  inputBarCollapsed: boolean;
  keyboardHidden: boolean;
  fallback: ReturnType<typeof setTimeout>;
}

// Sending used to collapse the bar, drop the keyboard and start the answer in
// the same frame: on a phone that's busy loading the turn, the collapse
// stuttered (Android especially). The bar now collapses first, the keyboard
// goes down with it, and the send fires once both are done.
export const useSendAfterCollapse = (onSend: () => void) => {
  const [sending, setSending] = useState(false);
  const pendingRef = useRef<PendingSend | undefined>(undefined);
  const send = useStableCallback(onSend);

  const flush = useCallback(() => {
    const pending = pendingRef.current;

    if (!pending) {
      return;
    }

    clearTimeout(pending.fallback);
    pendingRef.current = undefined;
    setSending(false);
    send();
  }, [send]);

  const flushWhenSettled = useCallback(
    (pending: PendingSend) => {
      if (
        pendingRef.current === pending &&
        pending.inputBarCollapsed &&
        pending.keyboardHidden
      ) {
        flush();
      }
    },
    [flush],
  );

  const startSend = useCallback(() => {
    if (pendingRef.current) {
      return;
    }

    const pending: PendingSend = {
      inputBarCollapseStarted: false,
      inputBarCollapsed: false,
      keyboardHidden: false,
      fallback: setTimeout(flush, SEND_FALLBACK_MS),
    };
    pendingRef.current = pending;
    setSending(true);

    KeyboardController.dismiss().then(() => {
      pending.keyboardHidden = true;
      flushWhenSettled(pending);
    });
  }, [flush, flushWhenSettled]);

  const onInputBarTransitionEnd = useCallback(() => {
    const pending = pendingRef.current;

    if (!pending?.inputBarCollapseStarted) {
      return;
    }

    pending.inputBarCollapsed = true;
    flushWhenSettled(pending);
  }, [flushWhenSettled]);

  useLayoutEffect(() => {
    if (sending && pendingRef.current) {
      pendingRef.current.inputBarCollapseStarted = true;
    }
  }, [sending]);

  // clean up if the inputbar goes away during transition
  useEffect(
    () => () => {
      const pending = pendingRef.current;

      if (pending) {
        clearTimeout(pending.fallback);
        pendingRef.current = undefined;
      }
    },
    [],
  );

  return { sending, startSend, onInputBarTransitionEnd };
};
