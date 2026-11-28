import React, { ReactNode, useMemo } from 'react';
import { DeviceCatalogue, onboardingChatModels } from 'helpers';
import { useCuratedModels } from 'hooks';
import type { OnboardingFinish } from 'navigation';
import { getAvailableSystemModel } from 'services';

import { OnboardingContext } from '../../hooks/useOnboarding';

interface OnboardingProviderProps {
  catalogue: DeviceCatalogue;
  onFinish: OnboardingFinish;
  children: ReactNode;
}

export const OnboardingProvider: React.FC<OnboardingProviderProps> = ({
  catalogue,
  onFinish,
  children,
}) => {
  const curatedModels = useCuratedModels(catalogue);
  const chatModels = useMemo(() => {
    const systemModel = getAvailableSystemModel();
    const downloadable = onboardingChatModels(catalogue);
    return systemModel ? [systemModel, ...downloadable] : downloadable;
  }, [catalogue]);

  const value = useMemo(
    () => ({ chatModels, onFinish, curatedModels }),
    [chatModels, onFinish, curatedModels],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
};
