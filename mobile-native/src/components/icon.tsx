import { SymbolView } from 'expo-symbols';
import type { ColorValue } from 'react-native';
import type { AndroidSymbol, SFSymbol } from 'expo-symbols';

// Semantic icon set: native SF Symbols on iOS, Material Symbols on Android.
const ICONS = {
  home: ['house.fill', 'home'],
  approvals: ['checkmark.seal.fill', 'verified'],
  pipeline: ['chart.bar.doc.horizontal.fill', 'route'],
  tasks: ['checklist', 'task_alt'],
  team: ['person.3.fill', 'groups'],
  inbox: ['bubble.left.and.bubble.right.fill', 'forum'],
  me: ['person.crop.circle.fill', 'person'],
  bank: ['building.columns.fill', 'account_balance'],
  bell: ['bell.fill', 'notifications'],
  crown: ['crown.fill', 'workspace_premium'],
  bellOff: ['bell.slash.fill', 'notifications_off'],
  reply: ['arrowshape.turn.up.left.fill', 'reply'],
  copy: ['doc.on.doc', 'content_copy'],
  mic: ['mic.fill', 'mic'],
  play: ['play.fill', 'play_arrow'],
  pause: ['pause.fill', 'pause'],
  trash: ['trash.fill', 'delete'],
  video: ['video.fill', 'videocam'],
  videoOff: ['video.slash.fill', 'videocam_off'],
  micOff: ['mic.slash.fill', 'mic_off'],
  speaker: ['speaker.wave.2.fill', 'volume_up'],
  flip: ['arrow.triangle.2.circlepath.camera.fill', 'flip_camera_ios'],
  hangup: ['phone.down.fill', 'call_end'],
  chevron: ['chevron.right', 'chevron_right'],
  plus: ['plus', 'add'],
  check: ['checkmark', 'check'],
  checkCircle: ['checkmark.circle.fill', 'check_circle'],
  circle: ['circle', 'radio_button_unchecked'],
  close: ['xmark', 'close'],
  bolt: ['bolt.fill', 'bolt'],
  warning: ['exclamationmark.triangle.fill', 'warning'],
  trend: ['chart.line.uptrend.xyaxis', 'trending_up'],
  clock: ['clock.fill', 'schedule'],
  call: ['phone.fill', 'call'],
  chat: ['message.fill', 'chat'],
  qr: ['qrcode.viewfinder', 'qr_code_scanner'],
  pin: ['mappin.and.ellipse', 'location_on'],
  logout: ['rectangle.portrait.and.arrow.right', 'logout'],
  faceid: ['faceid', 'fingerprint'],
  calculator: ['function', 'calculate'],
  send: ['arrow.up.circle.fill', 'send'],
  flag: ['flag.fill', 'flag'],
  doc: ['doc.text.fill', 'assignment'],
  personAdd: ['person.badge.plus', 'person_add'],
  note: ['square.and.pencil', 'edit_note'],
  money: ['banknote.fill', 'payments'],
  arrow: ['arrow.right', 'arrow_forward'],
  lock: ['lock.fill', 'lock'],
  mail: ['envelope.fill', 'mail'],
  globe: ['globe', 'public'],
  paperclip: ['paperclip', 'attach_file'],
  eye: ['eye.fill', 'visibility'],
  eyeOff: ['eye.slash.fill', 'visibility_off'],
  search: ['magnifyingglass', 'search'],
  card: ['person.text.rectangle.fill', 'badge'],
  download: ['arrow.down.circle.fill', 'download'],
  back: ['chevron.left', 'arrow_back'],
  desk: ['briefcase.fill', 'work'],
  building: ['building.2.fill', 'apartment'],
  shield: ['lock.shield.fill', 'shield'],
  settings: ['gearshape.fill', 'settings'],
  book: ['book.fill', 'menu_book'],
  calendar: ['calendar', 'calendar_month'],
  dialpad: ['circle.grid.3x3.fill', 'dialpad'],
  camera: ['camera.fill', 'photo_camera'],
  photo: ['photo.fill', 'image'],
  folder: ['folder.fill', 'folder'],
} satisfies Record<string, [SFSymbol, AndroidSymbol]>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: ColorValue }) {
  const [ios, android] = ICONS[name];
  return <SymbolView name={{ ios, android, web: android }} size={size} tintColor={color} type="monochrome" />;
}

export const iconPair = (name: IconName) => ({ sf: ICONS[name][0], md: ICONS[name][1] });
