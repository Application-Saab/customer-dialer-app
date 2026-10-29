import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type NativeCallLogEntry = {
  number: string;
  type: string;
  timestamp: number;
  duration: number;
  phoneAccountId: string;
};

export interface Spec extends TurboModule {
  getApiBaseUrl(): string;
  placeCall(phoneNumber: string): Promise<boolean>;
  queryCallLog(fromMillis: number): Promise<Array<NativeCallLogEntry>>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeCallTracker');
