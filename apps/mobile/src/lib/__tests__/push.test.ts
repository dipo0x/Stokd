import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError } from '../api';

type Perm = { granted: boolean; status: 'granted' | 'denied' | 'undetermined'; canAskAgain: boolean };
const perm = (status: Perm['status'], canAskAgain = true): Perm => ({ granted: status === 'granted', status, canAskAgain });

const mockNotifications = {
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: jest.fn<Promise<Perm>, []>(),
  requestPermissionsAsync: jest.fn<Promise<Perm>, []>(),
  getExpoPushTokenAsync: jest.fn(async () => ({ type: 'expo', data: 'ExponentPushToken[abc]' })),
  setNotificationChannelAsync: jest.fn(async () => null),
  AndroidImportance: { HIGH: 4 },
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  clearLastNotificationResponse: jest.fn(),
};
const mockDevice = { isDevice: true };
const mockApi = {
  hasSession: jest.fn(async () => true),
  registeredPushToken: jest.fn<Promise<string | null>, []>(async () => null),
  registerPushToken: jest.fn(async () => {}),
  unregisterPushToken: jest.fn(async () => {}),
  getPushPrefs: jest.fn<Promise<{ squadAlerts: boolean; boostAlerts: boolean }>, []>(),
  savePushPrefs: jest.fn<Promise<{ squadAlerts: boolean; boostAlerts: boolean }>, [unknown]>(),
};

jest.mock('expo-notifications', () => mockNotifications);
jest.mock('expo-device', () => mockDevice);
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'test-project' } } } } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('../api', () => {
  class ApiError extends Error {
    status: number;
    code: string;
    constructor(httpStatus: number, errorCode: string, message: string) {
      super(message);
      this.status = httpStatus;
      this.code = errorCode;
    }
  }
  // Looked up on each call: this factory runs before `mockApi` below is initialised.
  const call = (name: keyof typeof mockApi) => (...args: unknown[]) => (mockApi[name] as (...a: unknown[]) => unknown)(...args);
  return {
    ApiError,
    hasSession: call('hasSession'),
    registeredPushToken: call('registeredPushToken'),
    registerPushToken: call('registerPushToken'),
    unregisterPushToken: call('unregisterPushToken'),
    getPushPrefs: call('getPushPrefs'),
    savePushPrefs: call('savePushPrefs'),
  };
});

type Push = typeof import('../push');
let push: Push;

const notFound = () => new ApiError(404, 'not_found', 'Not found');

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockDevice.isDevice = true;
  mockApi.hasSession.mockResolvedValue(true);
  mockApi.registeredPushToken.mockResolvedValue(null);
  // A backend without push preferences, unless a test says otherwise.
  mockApi.getPushPrefs.mockRejectedValue(notFound());
  mockApi.savePushPrefs.mockRejectedValue(notFound());
  mockNotifications.getPermissionsAsync.mockResolvedValue(perm('undetermined'));
  mockNotifications.requestPermissionsAsync.mockResolvedValue(perm('granted'));
  jest.isolateModules(() => {
    push = require('../push') as Push;
  });
});

const setLocal = (p: { squadAlerts: boolean; boostAlerts: boolean }) => AsyncStorage.setItem('stokd.prefs', JSON.stringify(p));

describe('when to ask', () => {
  it('shows a banner for pushes that arrive while the app is open', async () => {
    expect(mockNotifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    const handler = mockNotifications.setNotificationHandler.mock.calls[0]![0] as { handleNotification: () => Promise<Record<string, boolean>> };
    await expect(handler.handleNotification()).resolves.toMatchObject({ shouldShowBanner: true, shouldShowList: true });
  });

  it('never asks on a quiet sync (app launch)', async () => {
    await push.syncPush();
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockApi.registerPushToken).not.toHaveBeenCalled();
  });

  it('asks when allowed and undecided, then registers the token', async () => {
    await push.syncPush({ ask: true });
    expect(mockNotifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(mockNotifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'test-project' });
    expect(mockApi.registerPushToken).toHaveBeenCalledWith('ExponentPushToken[abc]', 'ios');
  });

  it('does not ask again after a denial', async () => {
    mockNotifications.getPermissionsAsync.mockResolvedValue(perm('denied', true));
    await push.syncPush({ ask: true });
    mockNotifications.getPermissionsAsync.mockResolvedValue(perm('denied', false));
    await push.syncPush({ ask: true });
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockApi.registerPushToken).not.toHaveBeenCalled();
  });

  it('registers quietly when already allowed, once per token', async () => {
    mockNotifications.getPermissionsAsync.mockResolvedValue(perm('granted'));
    await push.syncPush();
    mockApi.registeredPushToken.mockResolvedValue('ExponentPushToken[abc]');
    await push.syncPush();
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockApi.registerPushToken).toHaveBeenCalledTimes(1);
  });

  it('replaces a rolled token', async () => {
    mockNotifications.getPermissionsAsync.mockResolvedValue(perm('granted'));
    mockApi.registeredPushToken.mockResolvedValue('ExponentPushToken[old]');
    await push.syncPush();
    expect(mockApi.unregisterPushToken).toHaveBeenCalledWith('ExponentPushToken[old]');
    expect(mockApi.registerPushToken).toHaveBeenCalledWith('ExponentPushToken[abc]', 'ios');
  });

  it('does nothing on a simulator or when signed out', async () => {
    mockNotifications.getPermissionsAsync.mockResolvedValue(perm('granted'));
    mockDevice.isDevice = false;
    await push.syncPush({ ask: true });
    mockDevice.isDevice = true;
    mockApi.hasSession.mockResolvedValue(false);
    await push.syncPush({ ask: true });
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockApi.registerPushToken).not.toHaveBeenCalled();
  });
});

describe('the Settings switches', () => {
  it('both off: unregisters, never asks', async () => {
    await setLocal({ squadAlerts: false, boostAlerts: false });
    mockApi.registeredPushToken.mockResolvedValue('ExponentPushToken[abc]');
    await push.syncPush({ ask: true });
    expect(mockApi.unregisterPushToken).toHaveBeenCalledWith('ExponentPushToken[abc]');
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockApi.registerPushToken).not.toHaveBeenCalled();
  });

  it('one on is enough to register', async () => {
    await setLocal({ squadAlerts: false, boostAlerts: true });
    await push.syncPush({ ask: true });
    expect(mockApi.registerPushToken).toHaveBeenCalled();
    expect(mockApi.unregisterPushToken).not.toHaveBeenCalled();
  });

  it("the server's switches win over this phone's", async () => {
    await setLocal({ squadAlerts: true, boostAlerts: true });
    mockApi.getPushPrefs.mockResolvedValue({ squadAlerts: false, boostAlerts: false });
    mockApi.registeredPushToken.mockResolvedValue('ExponentPushToken[abc]');
    await push.syncPush();
    expect(mockApi.unregisterPushToken).toHaveBeenCalledWith('ExponentPushToken[abc]');
    await expect(push.readAlertPrefs()).resolves.toEqual({ squadAlerts: false, boostAlerts: false });
  });

  it('an old backend (404) leaves the local switches in charge', async () => {
    await setLocal({ squadAlerts: false, boostAlerts: false });
    await push.syncPush();
    expect(mockApi.getPushPrefs).toHaveBeenCalled();
    await expect(push.readAlertPrefs()).resolves.toEqual({ squadAlerts: false, boostAlerts: false });
  });

  it('saves a change on the server', async () => {
    mockApi.savePushPrefs.mockResolvedValue({ squadAlerts: false, boostAlerts: true });
    await push.saveAlertPrefs({ squadAlerts: false, boostAlerts: true }, { squadAlerts: false });
    expect(mockApi.savePushPrefs).toHaveBeenCalledWith({ squadAlerts: false });
    await expect(push.readAlertPrefs()).resolves.toEqual({ squadAlerts: false, boostAlerts: true });
    // Nothing left to send: the next sync reads the server instead.
    mockApi.getPushPrefs.mockResolvedValue({ squadAlerts: false, boostAlerts: true });
    await push.syncPush();
    expect(mockApi.savePushPrefs).toHaveBeenCalledTimes(1);
  });

  it('a change that could not be saved is sent on the next sync, and is not overwritten by the server', async () => {
    mockApi.savePushPrefs.mockRejectedValueOnce(new ApiError(0, 'offline', 'Offline'));
    await push.saveAlertPrefs({ squadAlerts: false, boostAlerts: false }, { boostAlerts: false });
    mockApi.getPushPrefs.mockResolvedValue({ squadAlerts: true, boostAlerts: true });
    mockApi.savePushPrefs.mockResolvedValue({ squadAlerts: false, boostAlerts: false });
    mockApi.registeredPushToken.mockResolvedValue('ExponentPushToken[abc]');
    await push.syncPush();
    expect(mockApi.savePushPrefs).toHaveBeenLastCalledWith({ squadAlerts: false, boostAlerts: false });
    expect(mockApi.getPushPrefs).not.toHaveBeenCalled();
    expect(mockApi.unregisterPushToken).toHaveBeenCalledWith('ExponentPushToken[abc]');
  });
});

describe('tapping a push', () => {
  it('routes by kind', () => {
    expect(push.routeForPush({ kind: 'allowance_request', grantId: 7 })).toEqual({ pathname: '/sponsor/[grantId]', params: { grantId: '7' } });
    expect(push.routeForPush({ kind: 'squad_chat', squadId: '12' })).toEqual({ pathname: '/squad/[id]/chat', params: { id: '12' } });
    expect(push.routeForPush({ kind: 'wallet_moved' })).toEqual({ pathname: '/activity' });
    expect(push.routeForPush({ kind: 'security' })).toEqual({ pathname: '/security' });
    expect(push.routeForPush({ kind: 'mystery' })).toBeNull();
    expect(push.routeForPush(null)).toBeNull();
  });
});
