import React, { ReactNode, useMemo } from 'react';
import { DeviceCatalogue } from 'helpers';
import { useCuratedModels } from 'hooks';
import { Model } from 'types';

import { OnboardingContext } from '../../hooks/useOnboarding';

interface OnboardingProviderProps {
  catalogue: DeviceCatalogue;
  chatModel: Model;
  onFinish: () => void;
  children: ReactNode;
}

export const OnboardingProvider: React.FC<OnboardingProviderProps> = ({
  catalogue,
  chatModel,
  onFinish,
  children,
}) => {
  const curatedModels = useCuratedModels(catalogue);
  const value = useMemo(
    () => ({ chatModel, onFinish, curatedModels }),
    [chatModel, onFinish, curatedModels],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
};
