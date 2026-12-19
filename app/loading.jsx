import LogoLoader from "@/components/ui/LogoLoader";

export default function Loading() {
  return (
    <LogoLoader
      fullScreen={true}
      message="Initializing Postflyr..."
      subtext="Preparing workspace and security context"
    />
  );
}
