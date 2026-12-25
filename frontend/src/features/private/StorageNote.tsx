import { useEffect, useState } from "react";
import { supabase } from "./client";
import { describeStorage, type Storage } from "./storage";

/** One line under the page. It stays hidden until its migration is applied, or if the read fails. */
export default function StorageNote() {
  const [storage, setStorage] = useState<Storage | null>(null);
  useEffect(() => {
    let current = true;
    supabase.from("private_database_size").select("bytes, snapshot_bytes, sessions").maybeSingle().then(
      (result) => {
        if (current && !result.error) setStorage(describeStorage(result.data));
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, []);
  return storage && <p className={storage.warn ? "freshness warning" : "freshness"}>{storage.text}</p>;
}
