import test from "node:test";
import assert from "node:assert/strict";
import { verifiedMediaType } from "../lib/mediaAsset.mjs";

test("media registration checks provider metadata and workspace upload folder", () => {
  const folder = "/postflyr/org-a/upload-1";
  const file = { fileId: "file-123", name: "photo.png", filePath: folder + "/photo.png", fileType: "image",
    size: 100, url: "https://ik.example.test/photo.png", isPrivateFile: false };
  assert.equal(verifiedMediaType(file, "file-123", folder), "image");
  assert.equal(verifiedMediaType(file, "file-123", "/postflyr/org-b/upload-1"), null);
  for (const change of [{ fileType: "non-image" }, { isPrivateFile: true }, { size: 101 * 1024 * 1024 }, { url: "http://example.test/file" }])
    assert.equal(verifiedMediaType({ ...file, ...change }, "file-123", folder), null);
  assert.equal(verifiedMediaType({ ...file, name: "video.mp4", fileType: "non-image" }, "file-123", folder), "video");
});
