import React, { ReactNode, useEffect, useRef, useState } from 'react';
import { DeviceCatalogue, log, onboardingChatModels } from 'helpers';
import type { OnboardingFinish } from 'navigation';
import { getAvailableSystemModel, getDeviceCatalogue } from 'services';

import { LoadingScreen } from '../LoadingScreen/LoadingScreen';
import { OnboardingProvider } from './components';

interface OnboardingScreenProps {
  onFinish: OnboardingFinish;
  children: ReactNode;
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  onFinish,
  children,
}) => {
  const [catalogue, setCatalogue] = useState<DeviceCatalogue>();

  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  useEffect(() => {
    let isMounted = true;

    const loadCatalogue = async () => {
      try {
        const loaded = await getDeviceCatalogue();

        if (!isMounted) {
          return;
        }

        if (
          onboardingChatModels(loaded).length === 0 &&
          getAvailableSystemModel() === undefined
        ) {
          // Nothing to set up for the user: no onboarding.
          onFinishRef.current({ unseen: true });
          return;
        }

        setCatalogue(loaded);
      } catch (error) {
        log('OnboardingScreen getDeviceCatalogue', error);
        if (isMounted) {
          onFinishRef.current({ unseen: true });
        }
      }
    };

    loadCatalogue();

    return () => {
      isMounted = false;
    };
  }, []);

  if (catalogue === undefined) {
    return <LoadingScreen />;
  }

  return (
    <OnboardingProvider catalogue={catalogue} onFinish={onFinish}>
      {children}
    </OnboardingProvider>
  );
};
