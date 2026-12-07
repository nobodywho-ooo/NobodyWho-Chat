import React, { ReactNode, useEffect, useRef, useState } from 'react';
import { DeviceCatalogue, log, onboardingChatModel } from 'helpers';
import { Model } from 'types';
import { getDeviceCatalogue } from 'services';

import { LoadingScreen } from '../LoadingScreen/LoadingScreen';
import { OnboardingProvider } from './components';

interface OnboardingScreenProps {
  onFinish: () => void;
  children: ReactNode;
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  onFinish,
  children,
}) => {
  const [onboarding, setOnboarding] = useState<{
    catalogue: DeviceCatalogue;
    chatModel: Model;
  }>();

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

        const chatModel = onboardingChatModel(loaded);

        if (chatModel === undefined) {
          // Nothing to set up for the user: no onboarding.
          onFinishRef.current();
          return;
        }

        setOnboarding({ catalogue: loaded, chatModel });
      } catch (error) {
        log('OnboardingScreen getDeviceCatalogue', error);
        if (isMounted) {
          onFinishRef.current();
        }
      }
    };

    loadCatalogue();

    return () => {
      isMounted = false;
    };
  }, []);

  if (onboarding === undefined) {
    return <LoadingScreen />;
  }

  return (
    <OnboardingProvider
      catalogue={onboarding.catalogue}
      chatModel={onboarding.chatModel}
      onFinish={onFinish}
    >
      {children}
    </OnboardingProvider>
  );
};
