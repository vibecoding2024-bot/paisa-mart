import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Native: writes the CSV to the app cache and opens the share sheet (save to Files, Drive, email…). */
export async function saveStatementFile(fileName: string, csv: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Saving files is not available on this device.');
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  file.create();
  file.write(csv);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Wallet statement', UTI: 'public.comma-separated-values-text' });
}
