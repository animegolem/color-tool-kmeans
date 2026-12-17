// Native leg: `prune_sibling_pngs` as it is in tauri-app/src-tauri/src/ffmpeg.rs, extracted at run time by
// verify.mjs and compiled with these tests. Its callers keep 80 `video-frame-` files (ffmpeg.rs:262) and 10
// `video-strip-` files (ffmpeg.rs:167) in the app cache folder, which every video's frames share.
#[cfg(test)]
mod gate {
    use super::prune_sibling_pngs;
    use std::fs::{self, File};
    use std::path::{Path, PathBuf};
    use std::time::{Duration, SystemTime};

    struct Dir(PathBuf);
    impl Dir {
        fn new(tag: &str) -> Self {
            let p = std::env::temp_dir().join(format!("gate-prune-{tag}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&p);
            fs::create_dir_all(&p).unwrap();
            Dir(p)
        }
        /// A file whose modified time is `age` seconds before now: larger is older.
        fn file(&self, name: &str, age: u64) -> PathBuf {
            let p = self.0.join(name);
            let f = File::create(&p).unwrap();
            f.set_modified(SystemTime::now() - Duration::from_secs(age)).unwrap();
            p
        }
        fn count(&self, prefix: &str) -> usize {
            fs::read_dir(&self.0).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with(prefix)).count()
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn exists(p: &Path) -> bool {
        p.exists()
    }

    #[test]
    fn h_n1_keeps_the_newest_of_a_prefix() {
        let d = Dir::new("n1");
        let oldest: Vec<_> = (0..5).map(|i| d.file(&format!("video-frame-old{i}.png"), 1000 + i)).collect();
        for i in 0..79 {
            d.file(&format!("video-frame-new{i}.png"), 100 + i);
        }
        let out = d.file("video-frame-out.png", 1);
        prune_sibling_pngs(&out, "video-frame-", 80);
        assert_eq!(d.count("video-frame-"), 80, "exactly the newest 80 remain");
        assert!(oldest.iter().all(|p| !exists(p)), "the five oldest are gone");
        assert!(exists(&out));
    }

    #[test]
    fn h_n2_never_removes_the_file_just_written() {
        let d = Dir::new("n2");
        let out = d.file("video-frame-out.png", 5000); // written now, but with an old timestamp
        for i in 0..80 {
            d.file(&format!("video-frame-new{i}.png"), 10 + i);
        }
        prune_sibling_pngs(&out, "video-frame-", 80);
        assert!(exists(&out), "the frame the caller is about to show survives");
    }

    #[test]
    fn h_n3_leaves_other_prefixes_and_other_files_alone() {
        let d = Dir::new("n3");
        let strip = d.file("video-strip-a.png", 9000);
        let note = d.file("video-frame-notes.txt", 9000);
        let snap = d.file("snapshot-a.png", 9000);
        for i in 0..85 {
            d.file(&format!("video-frame-{i}.png"), 10 + i);
        }
        let out = d.file("video-frame-out.png", 1);
        prune_sibling_pngs(&out, "video-frame-", 80);
        assert!(exists(&strip) && exists(&note) && exists(&snap));
    }

    /// F-N1: one video's live frame is deleted by ordinary scrubbing on another. Video A's frame was shown
    /// and is still referenced by its bucket entry; Values then scrubs video B, writing a new file per scrub
    /// (video-scrubber.svelte.ts:79-81). The 81st write removes A's frame.
    #[test]
    fn f_n1_scrubbing_one_video_deletes_another_videos_live_frame() {
        let d = Dir::new("f1");
        let a_live = d.file("video-frame-a-entry.png", 10_000);
        let a_thumb = d.file("video-frame-thumb-a.png", 9_999);
        let mut last = d.file("video-frame-b-0.png", 900);
        for i in 1..=80u64 {
            last = d.file(&format!("video-frame-b-{i}.png"), 900 - i);
            prune_sibling_pngs(&last, "video-frame-", 80);
        }
        assert!(exists(&last));
        if exists(&a_live) && exists(&a_thumb) {
            panic!("FINDING-GONE F-N1: video A's live frame and thumbnail survived 80 scrubs of video B");
        }
        eprintln!(
            "GATE-OBSERVED F-N1: after 80 Values scrubs of video B, A's live frame exists={} and A's thumbnail exists={}",
            exists(&a_live),
            exists(&a_thumb)
        );
    }
}
