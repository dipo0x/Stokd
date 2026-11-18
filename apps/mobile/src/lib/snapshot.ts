import type { ComponentRef } from 'react';
import { NativeModules, Share, type View } from 'react-native';

export type ViewHandle = ComponentRef<typeof View>;

/**
 * Shares a view as a picture (PNG), with `message` as the caption where the app allows one. Builds
 * without the snapshot module (before the native rebuild) fall back to sharing the text alone.
 */
export async function shareView(view: ViewHandle | null, message: string) {
  if (view && NativeModules.RNViewShot) {
    const { captureRef } = require('react-native-view-shot') as typeof import('react-native-view-shot');
    const uri = await captureRef(view, { format: 'png', quality: 1, result: 'tmpfile' });
    // iOS shares the picture from `url`; the message rides along for apps that take a caption.
    return Share.share({ url: uri, message });
  }
  return Share.share({ message });
}

/** Puts a picture of the view on the clipboard, ready to paste into a chat. False on builds without the snapshot module. */
export async function copyViewImage(view: ViewHandle | null): Promise<boolean> {
  if (!view || !NativeModules.RNViewShot) return false;
  const { captureRef } = require('react-native-view-shot') as typeof import('react-native-view-shot');
  const Clipboard = require('expo-clipboard') as typeof import('expo-clipboard');
  const base64 = await captureRef(view, { format: 'png', quality: 1, result: 'base64' });
  await Clipboard.setImageAsync(base64);
  return true;
}
