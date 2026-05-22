import React, { useEffect, useRef } from 'react';
import { notification } from 'antd';

interface AlertEvent {
  type: 'success' | 'info' | 'warning' | 'error';
  message: string;
}

const AlertBox: React.FC = () => {
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const handler = (e: Event) => {
      const customEvent = e as CustomEvent<AlertEvent>;
      const { type, message } = customEvent.detail;
      notification[type]({
        message,
        placement: 'topRight',
        duration: 5,
      });
    };

    window.addEventListener('alert', handler as EventListener);
    return () => {
      window.removeEventListener('alert', handler as EventListener);
    };
  }, []);

  return null;
};

export default AlertBox;
