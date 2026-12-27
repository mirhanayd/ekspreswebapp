export type NotificationPrefs = { km5: boolean; km1: boolean; sound: boolean };

/** The distances the passenger wants to hear about: "5 ve 1 km", "1 km"; empty when alerts are off. */
export function alertDistances({ km5, km1 }: Pick<NotificationPrefs, 'km5' | 'km1'>) {
  if (km5 && km1) return '5 ve 1 km';
  return km5 ? '5 km' : km1 ? '1 km' : '';
}
