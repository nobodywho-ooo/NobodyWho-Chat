import { Platform } from 'react-native';

import {
  appleParameterCountBillions,
  appleModelSupportsToolCalling,
} from '../apple/appleModelVariant';

const mockAppleModelVariant = jest.fn();
const mockRequireOptionalNativeModule = jest.fn();
jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) =>
    mockRequireOptionalNativeModule(name),
}));

const setIosVersion = (version: string) =>
  Object.defineProperty(Platform, 'Version', {
    get: () => version,
    configurable: true,
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireOptionalNativeModule.mockReturnValue({
    appleModelVariant: mockAppleModelVariant,
  });
});

describe('appleParameterCountBillions', () => {
  test('AFM 3 Core is 3B and Core Advanced 20B', () => {
    expect(
      appleParameterCountBillions({ id: 'core3', displayName: 'Core' }),
    ).toBe(3);
    expect(
      appleParameterCountBillions({
        id: 'coreAdvanced3',
        displayName: 'Core Advanced',
      }),
    ).toBe(20);
  });

  test('before iOS 27 there is only the 3B model', () => {
    setIosVersion('26.4');
    expect(appleParameterCountBillions(undefined)).toBe(3);
  });

  test('iOS 27+ without an answer, or with an unknown variant, stays unknown', () => {
    setIosVersion('27.2');
    expect(appleParameterCountBillions(undefined)).toBe(0);
    expect(
      appleParameterCountBillions({ id: 'unknown', displayName: 'Next' }),
    ).toBe(0);
  });
});

describe('appleModelSupportsToolCalling', () => {
  test('a model above 3B gets tools', () => {
    expect(appleModelSupportsToolCalling(20)).toBe(true);
    expect(appleModelSupportsToolCalling(3.5)).toBe(true);
  });

  test('3B, smaller or unknown (0) gets none', () => {
    expect(appleModelSupportsToolCalling(3)).toBe(false);
    expect(appleModelSupportsToolCalling(1)).toBe(false);
    expect(appleModelSupportsToolCalling(0)).toBe(false);
  });
});

describe('getAppleModelVariant', () => {
  // The module handle is cached for the app's life; each case starts fresh.
  const load = () => {
    let variant!: typeof import('../apple/appleModelVariant');
    jest.isolateModules(() => {
      variant = require('../apple/appleModelVariant');
    });
    return variant.getAppleModelVariant();
  };

  test('passes on what the native module reports', async () => {
    mockAppleModelVariant.mockResolvedValue({
      id: 'coreAdvanced3',
      displayName: 'Core Advanced',
    });

    await expect(load()).resolves.toEqual({
      id: 'coreAdvanced3',
      displayName: 'Core Advanced',
    });
    expect(mockRequireOptionalNativeModule).toHaveBeenCalledWith(
      'SystemModelInfo',
    );
  });

  test('a variant this app does not know reads as unknown', async () => {
    mockAppleModelVariant.mockResolvedValue({
      id: 'core4',
      displayName: 'Core 4',
    });

    await expect(load()).resolves.toEqual({
      id: 'unknown',
      displayName: 'Core 4',
    });
  });

  test('nothing when the OS names no variant, the module is missing, or it fails', async () => {
    mockAppleModelVariant.mockResolvedValue(null);
    await expect(load()).resolves.toBeUndefined();

    mockAppleModelVariant.mockRejectedValue(new Error('boom'));
    await expect(load()).resolves.toBeUndefined();

    mockRequireOptionalNativeModule.mockReturnValue(null);
    await expect(load()).resolves.toBeUndefined();
  });

  test('is only asked on iOS', async () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', {
      get: () => 'android',
      configurable: true,
    });
    try {
      await expect(load()).resolves.toBeUndefined();
      expect(mockRequireOptionalNativeModule).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', {
        get: () => os,
        configurable: true,
      });
    }
  });
});
