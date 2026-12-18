import ImageKit from "imagekit";
export { formatImageKitUrl } from "./imagekitUrl";

const imagekit = new ImageKit({
  publicKey:
    process.env.IMAGEKIT_PUBLIC_KEY ||
    process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY ||
    "unconfigured_public_key",
  privateKey:
    process.env.IMAGEKIT_PRIVATE_KEY ||
    "unconfigured_private_key",
  urlEndpoint:
    process.env.IMAGEKIT_URL_ENDPOINT ||
    process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT ||
    "https://ik.imagekit.io/unconfigured"
});

export default imagekit;
