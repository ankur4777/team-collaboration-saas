import {defineConfig} from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins:[react()],
  test:{environment:'jsdom',include:['src/SubscriptionVisibility.test.tsx','src/desktopAlerts.test.ts','src/workspaceAccent.test.ts','src/WorkspaceFloatingChat.test.tsx','src/WorkspacePresence.test.tsx','src/lastPage.test.ts','src/conversationDrafts.test.tsx','src/DeleteMessageConfirmation.test.tsx','src/LogoutConfirmation.test.tsx','src/WorkspaceToastStack.test.tsx','src/AndroidVoice.test.tsx','src/useAndroidBack.test.tsx','src/BackgroundCallsSettings.test.tsx','src/MembersDashboard.test.tsx','src/useWorkspaceLiveRefresh.test.tsx','src/androidAlerts.test.ts','src/ChatCallHistory.test.tsx','src/HodTitle.test.tsx','src/hodNavigation.test.ts','src/HodWorkspace.test.tsx','src/useAutoDismissMessage.test.ts','src/useLocalCallAlerts.test.tsx','src/useCallRingtone.test.tsx','src/WorkspaceOverview.test.tsx','src/PlatformBackups.test.tsx','src/EmailPanel.test.tsx','src/ChatNotificationBell.test.tsx','src/MeetingsPanel.test.tsx', 'src/CallAccessibility.test.tsx', 'src/WorkspaceCalendar.test.tsx', 'src/SharedFilesPanel.test.tsx', 'src/OrganizationWork.test.tsx', 'src/ChatPanelIdentity.test.tsx', 'src/ChatGroupDialog.test.tsx', 'src/ProfileMenu.test.tsx', 'src/ChatFileMessage.test.tsx', 'src/WhatsAppChat.test.tsx'],restoreMocks:true},
});

