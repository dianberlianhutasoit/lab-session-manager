import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { router } from "expo-router";
import { Platform } from "react-native";

Notifications.setNotificationHandler({
  // Atur tampilan notifikasi
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

// Cek izin notifikasi
export async function checkNotificationPermissionAsync(): Promise<boolean> {
  if (!Device.isDevice) {
    return true;
  }
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === "granted";
  } catch (error) {
    console.warn(
      "[NotificationService] Gagal memeriksa status izin notifikasi:",
      error,
    );
    return false;
  }
}

// Daftarkan notifikasi push
export async function registerForPushNotificationsAsync(): Promise<
  string | null
> {
  if (process.env.EXPO_PUBLIC_LABORA_EMULATOR === '1') return null;
  let token: string | null = null;

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Default Notifications",
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#208AEF',
    });
  }

  if (!Device.isDevice) {
    console.warn(
      "[NotificationService] Push notification hanya dapat dijalankan pada perangkat fisik.",
    );
    return null;
  }

  try {
    const { status: existingStatus } =
      await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== "granted") {
      console.warn(
        "[NotificationService] Izin akses notifikasi ditolak oleh pengguna.",
      );
      return null;
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ??
      Constants?.easConfig?.projectId;

    const pushTokenData = await Notifications.getExpoPushTokenAsync({
      projectId,
    });
    token = pushTokenData.data;
  } catch (error) {
    console.error(
      "[NotificationService] Gagal mendapatkan Expo Push Token:",
      error,
    );
    return null;
  }

  return token;
}

// Pasang pendengar notifikasi
export function setupNotificationListeners(
  onNotificationReceived?: (notification: Notifications.Notification) => void,
  onNotificationResponse?: (
    response: Notifications.NotificationResponse,
  ) => void,
): () => void {
  const receivedSubscription = Notifications.addNotificationReceivedListener(
    (notification) => {
      if (onNotificationReceived) {
        onNotificationReceived(notification);
      }
    },
  );

  const responseSubscription =
    Notifications.addNotificationResponseReceivedListener((response) => {
      if (onNotificationResponse) {
        onNotificationResponse(response);
      } else {
        const type = response.notification.request.content.data?.type;
        if (type === "session_opened" || type === "schedule_updated" ||
          type === "SESSION_OPENED" || type === "SCHEDULE_UPDATED") router.push("/praktikan/jadwal");
        else if (type === "leave_decision" || type === "LEAVE_DECISION") router.push("/praktikan/izin");
        else if (type === "fine_created" || type === "payment_success" || type === "payment_failed") {
          router.push("/praktikan/tagihan");
        }
      }
    });

  return () => {
    receivedSubscription.remove();
    responseSubscription.remove();
  };
}
