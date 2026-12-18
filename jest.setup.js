/* eslint-env jest */

// Native modules have no implementation under Jest; use the libraries' mocks.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-native-voice/voice', () => ({
  __esModule: true,
  default: {
    start: jest.fn(() => Promise.resolve()),
    stop: jest.fn(() => Promise.resolve()),
    cancel: jest.fn(() => Promise.resolve()),
    destroy: jest.fn(() => Promise.resolve()),
    removeAllListeners: jest.fn(),
    isAvailable: jest.fn(() => Promise.resolve(1)),
  },
}));

// An in-memory Keychain, per service. Tests can read it via
// require('react-native-keychain').__store and clear it between tests.
jest.mock('react-native-keychain', () => {
  const store = new Map();
  return {
    __store: store,
    ACCESSIBLE: {
      AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AfterFirstUnlockThisDeviceOnly',
    },
    getGenericPassword: jest.fn(async ({ service } = {}) =>
      store.has(service)
        ? {
            service,
            username: store.get(service).username,
            password: store.get(service).password,
          }
        : false,
    ),
    setGenericPassword: jest.fn(
      async (username, password, { service } = {}) => {
        store.set(service, { username, password });
        return { service, storage: 'mock' };
      },
    ),
    resetGenericPassword: jest.fn(async ({ service } = {}) =>
      store.delete(service),
    ),
  };
});
