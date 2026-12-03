import { deleteObject, getBlob, getMetadata, getStorage, listAll, ref, uploadBytes, type FirebaseStorage } from "firebase/storage";
import type { FirebaseApp } from "firebase/app";
import type { AttachmentBacking } from "./attachmentCloud";

/** 画像のクラウドの置き場(Firebase Storage) */
export class StorageBacking implements AttachmentBacking {
  private storage: FirebaseStorage;

  constructor(app: FirebaseApp) {
    this.storage = getStorage(app);
  }

  async put(path: string, blob: Blob): Promise<void> {
    await uploadBytes(ref(this.storage, path), blob, { contentType: "image/jpeg" });
  }

  async get(path: string, maxBytes: number): Promise<Blob | null> {
    try {
      return await getBlob(ref(this.storage, path), maxBytes);
    } catch (e) {
      if ((e as { code?: string }).code === "storage/object-not-found") return null;
      throw e;
    }
  }

  async delete(path: string): Promise<void> {
    await deleteObject(ref(this.storage, path));
  }

  async list(folder: string): Promise<{ name: string; created: number }[]> {
    const res = await listAll(ref(this.storage, folder));
    const out: { name: string; created: number }[] = [];
    for (const item of res.items) {
      try {
        const meta = await getMetadata(item);
        out.push({ name: item.name, created: Date.parse(meta.timeCreated) });
      } catch {
        // 読めないものは、片づけない
      }
    }
    return out;
  }
}
