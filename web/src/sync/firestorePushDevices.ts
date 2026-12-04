import { deleteDoc, doc, setDoc, type Firestore } from "firebase/firestore";
import type { PushDeviceBacking, PushDeviceDoc } from "./webPushDelivery";

/**
 * Firestore の users/{uid}/pushDevices/{端末の id}。自分のデータの下なので、いまの firestore.rules のまま読み書きできる。
 * サーバーが付ける「送った印」(sent)を消さないよう、書くのは自分の項目だけ(merge)
 */
export class FirestorePushDevices implements PushDeviceBacking {
  constructor(private db: Firestore) {}

  async write(uid: string, deviceId: string, d: PushDeviceDoc): Promise<void> {
    await setDoc(doc(this.db, "users", uid, "pushDevices", deviceId), { ...d }, { merge: true });
  }

  async remove(uid: string, deviceId: string): Promise<void> {
    await deleteDoc(doc(this.db, "users", uid, "pushDevices", deviceId));
  }
}
