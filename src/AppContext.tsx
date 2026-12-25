import { createContext, useContext } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type {
  ArchiveItem,
  BootstrapData,
  Email,
  MetaInfo,
  NotificationItem,
  ProviderCatalogItem,
  Settings,
  SweepSummary,
  SyncStatus,
  Template,
} from './types';

export type ToastKind = 'success' | 'error' | 'info' | 'warning';

export interface AppContextValue {
  emails: Email[];
  templates: Template[];
  archive: ArchiveItem[];
  settings: Settings;
  providerCatalog: ProviderCatalogItem[];
  sync: SyncStatus;
  notifications: NotificationItem[];
  meta: MetaInfo;
  currentUser: any;
  setEmails: Dispatch<SetStateAction<Email[]>>;
  setTemplates: Dispatch<SetStateAction<Template[]>>;
  setArchive: Dispatch<SetStateAction<ArchiveItem[]>>;
  setSettings: Dispatch<SetStateAction<Settings | null>>;
  setSync: Dispatch<SetStateAction<SyncStatus | null>>;
  setNotifications: Dispatch<SetStateAction<NotificationItem[]>>;
  refresh: (opts?: { silent?: boolean }) => Promise<BootstrapData | null>;
  mergeNotifications: (list: NotificationItem[], announce?: boolean) => void;
  handleSweep: (sweep?: SweepSummary | null, opts?: { silent?: boolean }) => void;
  toast: (text: string, kind?: ToastKind) => void;
  logout: () => Promise<void>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppContext');
  return ctx;
}
