/**
 * Receipt image acquisition (T036, US3, FR-009): camera or gallery via
 * expo-image-picker. Returns a local file URI, or null when the user cancels.
 * Permission strings come from T006's app.json plugin config.
 */
import * as ImagePicker from 'expo-image-picker';

import { VaultNoteError } from '@/lib/errors';

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: 'images',
  quality: 0.9, // keep small text legible for OCR
  allowsEditing: false,
  exif: false,
};

export async function captureReceiptPhoto(): Promise<string | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    throw new VaultNoteError('VALIDATION', 'Camera permission denied');
  }
  const result = await ImagePicker.launchCameraAsync(PICKER_OPTIONS);
  return result.canceled ? null : (result.assets[0]?.uri ?? null);
}

export async function pickReceiptImage(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
  return result.canceled ? null : (result.assets[0]?.uri ?? null);
}
