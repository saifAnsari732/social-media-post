"use client";

import ContentSafetyScanner from "./ContentSafetyScanner";
import { isActiveSocialPlatform } from "@/lib/socialPlatforms.mjs";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { 
  Send, 
  Calendar, 
  Clock, 
  UploadCloud, 
  CheckCircle2, 
  AlertCircle,
  Hash,
  Smile,
  Globe,
  Trash2,
  RefreshCw,
  Zap,
  ArrowRight,
  Eye,
  FileText,
  Heart,
  MessageCircle,
  Bookmark,
  Share2,
  ThumbsUp,
  MoreHorizontal,
  X,
  XCircle,
  StopCircle,
  Minus,
  Layers,
  Check,
  CheckCheck,
  Sliders,
  Plus,
  Edit3,
  Play,
  FileVideo,
  Image as ImageIcon,
  MessageSquareOff,
  Copy,
  Type,
  Flame,
  BookOpen,
  Lightbulb,
  TrendingUp,
  Tag,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  AlertTriangle,
  Volume2,
  VolumeX,
  Scale,
  FileCheck,
  Camera,
  Cpu,
  Terminal as Bot,
  FolderPlus,
  Folder,
  Music,
  Mic,
  Sliders as Sparkles,
  Fingerprint
} from "lucide-react";
import toast from "react-hot-toast";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import { getStoredUser, checkPlanAccess } from "@/lib/user";
import MediaPreviewModal from "@/components/modals/MediaPreviewModal";
import { formatImageKitUrl } from "@/lib/imagekitUrl";
import { sanitizeForStandardTweetTier } from "@/lib/twitterCostOptimizer";

function convertToUnicodeBold(str) {
  const map = {
    'a': '𝗮', 'b': '𝗯', 'c': '𝗰', 'd': '𝗱', 'e': '𝗲', 'f': '𝗳', 'g': '𝗴', 'h': '𝗵', 'i': '𝗶',
    'j': '𝗷', 'k': '𝗸', 'l': '𝗹', 'm': '𝗺', 'n': '𝗻', 'o': '𝗼', 'p': '𝗽', 'q': '𝗾', 'r': '𝗿',
    's': '𝘀', 't': '𝘁', 'u': '𝘂', 'v': '𝘃', 'w': '𝘄', 'x': '𝘅', 'y': '𝘆', 'z': '𝘇',
    'A': '𝗔', 'B': '𝗕', 'C': '𝗖', 'D': '𝗗', 'E': '𝗘', 'F': '𝗙', 'G': '𝗚', 'H': '𝗛', 'I': '𝗜',
    'J': '𝗝', 'K': '𝗞', 'L': '𝗟', 'M': '𝗠', 'N': '𝗡', 'O': '𝗢', 'P': '𝗣', 'Q': '𝗤', 'R': '𝗥',
    'S': '𝗦', 'T': '𝗧', 'U': '𝗨', 'V': '𝗩', 'W': '𝗪', 'X': '𝗫', 'Y': '𝗬', 'Z': '𝗭',
    '0': '𝟬', '1': '𝟭', '2': '𝟮', '3': '𝟯', '4': '𝟰', '5': '𝟱', '6': '𝟲', '7': '𝟳', '8': '𝟴', '9': '𝟵'
  };
  return str.split('').map(c => map[c] || c).join('');
}

function convertToUnicodeItalic(str) {
  const map = {
    'a': '𝘢', 'b': '𝘣', 'c': '𝘤', 'd': '𝘥', 'e': '𝘦', 'f': '𝘧', 'g': '𝘨', 'h': '𝘩', 'i': '𝘪',
    'j': '𝘫', 'k': '𝘬', 'l': '𝘭', 'm': '𝘮', 'n': '𝘯', 'o': '𝘰', 'p': '𝘱', 'q': '𝘲', 'r': '𝘳',
    's': '𝘴', 't': '𝘵', 'u': '𝘶', 'v': '𝘷', 'w': '𝘸', 'x': '𝘹', 'y': '𝘺', 'z': '𝘻',
    'A': '𝘈', 'B': '𝘉', 'C': '𝘊', 'D': '𝘋', 'E': '𝘌', 'F': '𝘍', 'G': '𝘎', 'H': '𝘏', 'I': '𝘐',
    'J': '𝘑', 'K': '𝘒', 'L': '𝘓', 'M': '𝘔', 'N': '𝘕', 'O': '𝘖', 'P': '𝘗', 'Q': '𝘘', 'R': '𝘙',
    'S': '𝘚', 'T': '𝘛', 'U': '𝘜', 'V': '𝘝', 'W': '𝘞', 'X': '𝗫', 'Y': '𝘠', 'Z': '𝘡'
  };
  return str.split('').map(c => map[c] || c).join('');
}

function renderFormattedHashtags(text, customHighlightClass = "text-indigo-600 font-semibold hover:underline cursor-pointer") {
  if (!text) return null;
  const regex = /(#[a-zA-Z0-9_\u0900-\u097F]+|@[a-zA-Z0-9_.]+|https?:\/\/[^\s]+)/g;
  const parts = text.split(regex);
  return parts.map((part, i) => {
    if (part.startsWith("#")) {
      return (
        <span key={i} className={customHighlightClass}>
          {part}
        </span>
      );
    }
    if (part.startsWith("@")) {
      return (
        <span key={i} className="text-indigo-600 font-bold hover:underline cursor-pointer">
          {part}
        </span>
      );
    }
    if (part.startsWith("http://") || part.startsWith("https://")) {
      return (
        <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline font-medium">
          {part}
        </a>
      );
    }
    return part;
  });
}

export default function PublisherPage() {
  const [user, setUser] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState(null);
  const mediaUploadSequence = useRef(0);
  const mediaSource = useRef(null);
  mediaSource.current = { file,url:filePreview };
  useEffect(() => () => {
    if (filePreview?.startsWith("blob:")) URL.revokeObjectURL(filePreview);
  },[filePreview]);
  useEffect(() => () => { mediaUploadSequence.current++; },[]);
  const [title, setTitle] = useState("");
  const [campaignName,setCampaignName]=useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [topic, setTopic] = useState("");
  const [selectedTone, setSelectedTone] = useState("viral"); // 'viral' | 'professional' | 'story' | 'promo' | 'educational'
  const [generating, setGenerating] = useState(false);
  const [posting, setPosting] = useState(false);
  const [results, setResults] = useState(null);
  const [publishMode, setPublishMode] = useState("draft"); // 'draft' (default) | 'now' | 'schedule'
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleTime, setScheduleTime] = useState("18:30");
  const [processingAction, setProcessingAction] = useState(""); // 'upload' | 'draft' | 'publish' | 'schedule'
  const publishAbortControllerRef = useRef(null);
  const [isPublishCancelled, setIsPublishCancelled] = useState(false);
  const [publishProgress, setPublishProgress] = useState({
    total: 0,
    completed: 0,
    failed: 0,
    remaining: 0,
    currentAccountId: null,
    statusByAccount: {},
    isFinished: false
  });
  const [disableComments, setDisableComments] = useState(false);
  const [youtubeFormat, setYoutubeFormat] = useState("auto"); // 'auto' | 'shorts' | 'standard'
  const [youtubePrivacy, setYoutubePrivacy] = useState("public"); // 'public' | 'unlisted' | 'private'
  const [youtubeMadeForKids, setYoutubeMadeForKids] = useState(false);
  const [youtubeCategory, setYoutubeCategory] = useState("22");
  const [instagramPlacement, setInstagramPlacement] = useState("reels"); // 'reels' | 'feed' | 'stories'
  const [instagramShareToFeed, setInstagramShareToFeed] = useState(true);
  const [facebookPlacement, setFacebookPlacement] = useState("reels_video"); // 'reels_video' | 'feed'
  const [showChannelOptimization, setShowChannelOptimization] = useState(false); // Collapsed by default as requested
  const [videoDimensions, setVideoDimensions] = useState(null); // { width, height, duration, isVertical, isShortsCompatible }
  const [previewTab, setPreviewTab] = useState("instagram");
  const [editingPost, setEditingPost] = useState(null);
  const [previewMedia, setPreviewMedia] = useState(null);
  const [showCopyrightModal, setShowCopyrightModal] = useState(false);
  const [showAudioGuideModal, setShowAudioGuideModal] = useState(false);
  const [ownerBusiness, setOwnerBusiness] = useState("Kisan Groups");
  const [ownerWhatsapp, setOwnerWhatsapp] = useState("63900 59995");
  const [ownerEmail, setOwnerEmail] = useState("info@kisangroups.in");
  const [ownerWebsite, setOwnerWebsite] = useState("www.kisangroups.in");
  const [customDisclaimerText, setCustomDisclaimerText] = useState("");
  const [isDisclaimerTextCustomized, setIsDisclaimerTextCustomized] = useState(false);
  const [copyrightTab, setCopyrightTab] = useState("form");
  const [showDisputeModal, setShowDisputeModal] = useState(false);
  const [disputePlatform, setDisputePlatform] = useState("youtube"); // 'youtube' | 'meta'
  const [customDisputeText, setCustomDisputeText] = useState("");
  const fileInputRef = useRef(null);
  const videoPreviewRef = useRef(null);
  const imagePreviewRef = useRef(null);
  const router = useRouter();

  const isVideo = Boolean(
    file?.type?.startsWith("video/") || 
    file?.name?.match(/\.(mp4|mov|webm|avi|m4v|mkv|3gp)$/i) ||
    filePreview?.startsWith("data:video") ||
    filePreview?.includes("video") ||
    filePreview?.match(/\.(mp4|mov|webm|avi|m4v|mkv)$/i) ||
    editingPost?.mediaType === "video"
  );

  const [recentPosts, setRecentPosts] = useState([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const [hashtagGroups, setHashtagGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [newGroupNameInput, setNewGroupNameInput] = useState("");
  const [showCreateGroupInput, setShowCreateGroupInput] = useState(false);
  const [newSelfTagInput, setNewSelfTagInput] = useState("");
  const [showAddTagInput, setShowAddTagInput] = useState(false);

  useEffect(() => {
    const activeUser = getStoredUser();
    setUser(activeUser);
    const idea = new URLSearchParams(window.location.search).get("idea");
    const date = new URLSearchParams(window.location.search).get("date");
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))) {
      setScheduleDate(date);
      setPublishMode("schedule");
    }
    if (idea) setDescription(idea.slice(0, 4000));
    fetchAccounts(activeUser.userId);
    fetchRecentPosts(activeUser.userId);

    try {
      const savedBusiness = localStorage.getItem("c_owner_business");
      const savedWhatsapp = localStorage.getItem("c_owner_whatsapp");
      const savedEmail = localStorage.getItem("c_owner_email");
      const savedWebsite = localStorage.getItem("c_owner_website");
      if (savedBusiness) setOwnerBusiness(savedBusiness);
      if (savedWhatsapp) setOwnerWhatsapp(savedWhatsapp);
      if (savedEmail) setOwnerEmail(savedEmail);
      if (savedWebsite) setOwnerWebsite(savedWebsite);

      const savedGroups = localStorage.getItem("user_hashtag_groups");
      if (savedGroups) {
        const parsed = JSON.parse(savedGroups);
        if (Array.isArray(parsed)) {
          // Remove default demo groups if they were previously saved
          const cleanGroups = parsed.filter(g => 
            g.id !== "grp_kisan" && 
            g.id !== "grp_viral" && 
            g.id !== "grp_business" &&
            !g.name?.includes("Kisan") &&
            !g.name?.includes("Viral Reels") &&
            !g.name?.includes("Business & Brand")
          );
          setHashtagGroups(cleanGroups);
          if (cleanGroups.length > 0) {
            setSelectedGroupId(cleanGroups[0].id);
          } else {
            setSelectedGroupId("");
          }
          localStorage.setItem("user_hashtag_groups", JSON.stringify(cleanGroups));
        }
      }
    } catch (e) {}

    const storedEdit = localStorage.getItem("edit_post");
    if (storedEdit) {
      try {
        const postToEdit = JSON.parse(storedEdit);
        localStorage.removeItem("edit_post");
        if (postToEdit) {
          handleStartEdit(postToEdit);
        }
      } catch (e) {}
    }
  }, []);

  async function fetchRecentPosts(userId) {
    try {
      setLoadingPosts(true);
      const targetUserId = userId || user?.userId || getStoredUser()?.userId;
      const res = await fetch(`/api/post?t=${Date.now()}`, {
        headers: { "x-user-id": targetUserId },
        cache: "no-store"
      });
      const data = await res.json();
      setRecentPosts(data.posts || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingPosts(false);
    }
  }

  function handleStartEdit(post) {
    mediaUploadSequence.current++;
    setUploadingMedia(false);
    setEditingPost(post);
    setTitle(post.title || "");
    setCampaignName(post.campaignName || "");
    setDescription(post.description || "");
    setTags(Array.isArray(post.tags) ? post.tags.join(", ") : post.tags || "");
    const retired = new Set((post.channelDetails || []).filter(channel=>!isActiveSocialPlatform(channel.platform)).map(channel=>String(channel.id)));
    setSelectedIds((post.accountIds || []).filter(id=>!retired.has(String(id))));
    setPublishMode(post.status === "Scheduled" ? "schedule" : "draft");
    if(post.scheduledAt && Number.isFinite(Date.parse(post.scheduledAt))){
      const when=new Date(post.scheduledAt);
      const local=new Date(+when-when.getTimezoneOffset()*60000).toISOString();
      setScheduleDate(local.slice(0,10));setScheduleTime(local.slice(11,16));
    }
    setDisableComments(Boolean(post.disableComments));
    setYoutubeFormat(post.youtubeFormat || "auto");
    setYoutubePrivacy(post.youtubePrivacy || "public");
    setYoutubeMadeForKids(Boolean(post.youtubeMadeForKids));
    setYoutubeCategory(post.youtubeCategory || "22");
    setInstagramPlacement(post.instagramPlacement || "reels");
    setInstagramShareToFeed(post.instagramShareToFeed !== false);
    setFacebookPlacement(post.facebookPlacement || "reels_video");
    setFile(null);
    if (post.mediaUrl) {
      setFilePreview(post.mediaUrl);
    } else {
      setFilePreview(null);
    }
    toast.success(`✍️ Editing "${post.title || 'Draft'}" — Loaded into composer!`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleDeletePost(postOrId) {
    const postId = typeof postOrId === "object" ? (postOrId._id || postOrId.id) : postOrId;
    const post = typeof postOrId === "object" ? postOrId : recentPosts.find(p => (p._id === postId || p.id === postId));
    const isPublished = post && (post.status === "Published" || post.status === "Partial");

    let deleteFromChannels = false;
    if (isPublished) {
      deleteFromChannels = confirm("This post was published to social media channels.\n\nClick OK to DELETE from social channels (Facebook, YouTube, X, etc.) AND PostFly.\n\nClick CANCEL to only remove from PostFly (keeping it live on social channels).");
    } else {
      if (!confirm("Are you sure you want to delete this post/draft?")) return;
    }

    try {
      const activeUserId = user?.userId || getStoredUser()?.userId;
      const res = await fetch(`/api/post?id=${postId}&deleteFromChannels=${deleteFromChannels ? "true" : "false"}`, {
        method: "DELETE",
        headers: { "x-user-id": activeUserId }
      });
      const data = await res.json();
      if (data.success) {
        toast.success(deleteFromChannels ? "Post deleted from social channels and PostFly!" : "Post/draft deleted successfully!");
        if (editingPost && (editingPost._id === postId || editingPost.id === postId)) {
          setEditingPost(null);
          setTitle("");
          setDescription("");
          setTags("");
          removeFile();
        }
        await fetchRecentPosts(activeUserId);
      } else {
        toast.error("Failed to delete post");
      }
    } catch (e) {
      toast.error("Error deleting post");
    }
  }

  async function handlePublishDraft(postId) {
    const activeUserId = user?.userId || getStoredUser()?.userId;
    const allowed = checkPlanAccess({ action: "publish_post", router, toast });
    if (!allowed) return;
    setPosting(true);
    setProcessingAction("publish");
    try {
      const res = await fetch("/api/post", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": activeUserId || ""
        },
        body: JSON.stringify({ postId, action: "publish_now" })
      });
      const data = await res.json();
      if (data.status === "Awaiting confirmation") {
        toast("Submitted. Waiting for platform confirmation.");
        fetchRecentPosts(activeUserId);
      } else if (data.success) {
        toast.success("Draft published successfully!");
        fetchRecentPosts(activeUserId);
      } else {
        toast.error(data.error || "Failed to publish draft");
      }
    } catch (err) {
      toast.error(err?.message || "Error publishing draft");
    } finally {
      setPosting(false);
    }
  }

  async function fetchAccounts(userId) {
    try {
      const res = await fetch("/api/accounts", {
        headers: { "x-user-id": userId }
      });
      const data = await res.json();
      if (data.accounts && data.accounts.length > 0) {
        setAccounts(data.accounts);
        setSelectedIds(data.accounts.map(a => a._id));
      } else {
        setAccounts([]);
        setSelectedIds([]);
      }
    } catch (e) {
      setAccounts([]);
      setSelectedIds([]);
    }
  }

  async function uploadComposerFile(fileToUpload) {
    const video = fileToUpload.type?.startsWith("video/") || /\.(mp4|mov|webm|avi|m4v|mkv|3gp)$/i.test(fileToUpload.name);
    try {
      const authResponse = await fetch("/api/upload/auth");
      if (authResponse.ok) {
        const auth = await authResponse.json();
        if (auth.signature && auth.token && auth.publicKey) {
          const data = new FormData();
          data.append("file",fileToUpload);
          data.append("fileName",fileToUpload.name.replace(/[^a-zA-Z0-9_.-]/g,"_"));
          data.append("publicKey",auth.publicKey);
          data.append("signature",auth.signature);
          data.append("expire",String(auth.expire));
          data.append("token",auth.token);
          data.append("folder",video ? "/social_posts/videos" : "/social_posts/images");
          data.append("useUniqueFileName","true");
          const response = await fetch("https://upload.imagekit.io/api/v1/files/upload",{ method:"POST",body:data });
          if (response.ok) {
            const uploaded = await response.json();
            if (uploaded.url) return formatImageKitUrl(uploaded.url,video);
          }
        }
      }
    } catch {
      // The server upload remains available when the direct CDN request fails.
    }
    const body = new FormData();
    body.append("file",fileToUpload);
    const response = await fetch("/api/upload",{ method:"POST",body });
    const uploaded = await response.json();
    if (!response.ok || !uploaded.success || !uploaded.url) throw new Error(uploaded.error || "Media upload failed.");
    return formatImageKitUrl(uploaded.url,video);
  }

  async function handleFileChange(e) {
    const next = e.target.files?.[0];
    if (!next) return;
    const sequence = ++mediaUploadSequence.current;
    setFile(next);
    setFilePreview(URL.createObjectURL(next));
    setUploadingMedia(true);
    setProcessingAction("upload");
    try {
      const url = await uploadComposerFile(next);
      if (mediaUploadSequence.current !== sequence) return;
      setFilePreview(url);
      toast.success("Media uploaded.");
    } catch (error) {
      if (mediaUploadSequence.current === sequence) toast.error(error.message || "Media upload failed.");
    } finally {
      if (mediaUploadSequence.current === sequence) setUploadingMedia(false);
    }
  }

  async function replaceScannedImage(next,expected) {
    const isSameImage = () => mediaSource.current.file === expected.file && mediaSource.current.url === expected.source;
    if (!isSameImage() || uploadingMedia || posting) throw new Error("The attachment changed. Run a new scan.");
    const sequence = ++mediaUploadSequence.current;
    setUploadingMedia(true);
    setProcessingAction("upload");
    try {
      const url = await uploadComposerFile(next);
      if (mediaUploadSequence.current !== sequence || !isSameImage()) throw new Error("The attachment changed before the new image was ready.");
      setFile(next);
      setFilePreview(url);
      toast.success("Revised image uploaded. Running a fresh scan.");
    } finally {
      if (mediaUploadSequence.current === sequence) setUploadingMedia(false);
    }
  }

  function removeFile() {
    mediaUploadSequence.current++;
    setUploadingMedia(false);
    setFile(null);
    setFilePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function toggleSelect(id) {
    setSelectedIds(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  }

  function handleToggleSelectAll() {
    if (selectedIds.length === accounts.length && accounts.length > 0) {
      setSelectedIds([]);
      toast("Deselected all channels", { icon: "🧹" });
    } else {
      setSelectedIds(accounts.map(a => a._id));
      toast.success(`Selected all ${accounts.length} channels!`);
    }
  }

  function handleSelectGroup(group) {
    if (group === "meta") {
      const metaIds = accounts.filter(a => a.platform === "facebook" || a.platform === "instagram" || a.platform === "threads").map(a => a._id);
      setSelectedIds(metaIds);
      toast.success(`Selected ${metaIds.length} Meta channels!`);
    } else if (group === "video") {
      const videoIds = accounts.filter(a => a.platform === "youtube" || a.platform === "instagram").map(a => a._id);
      setSelectedIds(videoIds);
      toast.success(`Selected ${videoIds.length} video channels!`);
    }
  }

  const [selectedLength, setSelectedLength] = useState("short"); // 'short' | 'medium' | 'long' | 'epic'
  const [selectedHashtagCount, setSelectedHashtagCount] = useState(15); // 5 | 15 | 25 | 30
  const [enhancingPrompt, setEnhancingPrompt] = useState(false);
  const [enhanceCount, setEnhanceCount] = useState(0);

  function smartEnhanceKeywords(input, tone = "viral", iteration = 0) {
    const clean = input.replace(/^(The ultimate viral breakdown on|Exclusive launch and special discount breakdown for|5 Actionable step-by-step master tactics for|The untold behind-the-scenes journey of|Executive analysis and strategic roadmap on|Stop guessing with|The complete roadmap to|Actionable Implementation Playbook:|Strategic Growth Framework:|High-Converting Campaign:|Behind-The-Scenes Case Study:|Executive Strategic Briefing:)\s*:?\s*/i, "").trim();
    if (!clean) return "Strategic Growth Framework: 5 Proven Tactics Top 1% Leaders Use to Multiply Engagement and Conversions in 2026";
    
    const formatted = clean.charAt(0).toUpperCase() + clean.slice(1);
    const lower = clean.toLowerCase();

    let context = "high-performance execution and scalable workflow";
    if (lower.includes("kisan") || lower.includes("agri") || lower.includes("fertilizer") || lower.includes("crop") || lower.includes("farm")) {
      context = "maximizing crop yield efficiency, organic nutrition, and farmer profitability";
    } else if (lower.includes("ai") || lower.includes("software") || lower.includes("tech") || lower.includes("tool")) {
      context = "leveraging modern automation and scalable digital workflows";
    } else if (lower.includes("business") || lower.includes("brand") || lower.includes("sales") || lower.includes("client")) {
      context = "accelerating customer acquisition, retention, and market authority";
    }

    if (tone === "promo" || tone === "sales") {
      return `High-Converting Campaign: Unveiling the game-changing value proposition of ${formatted} — featuring key competitive advantages, real-world ROI, and an irresistible call to action`;
    }
    if (tone === "educational" || tone === "actionable") {
      return `Actionable Implementation Playbook: Step-by-step masterclass on ${formatted} (${context}) with 3 critical execution secrets and immediate beginner-to-pro milestones`;
    }
    if (tone === "story") {
      return `Behind-The-Scenes Case Study: The untold evolution of ${formatted} — the defining crisis overcome, transformative breakthroughs achieved, and universal takeaways for ambitious creators`;
    }
    if (tone === "professional" || tone === "authority") {
      return `Executive Strategic Briefing: In-depth analysis of ${formatted} exploring macro market shifts, structural barriers, and a future-proof roadmap for sustained industry leadership`;
    }
    return `Strategic Growth Framework: Why ${formatted} is transforming the industry — 3 counterintuitive secrets, high-retention frameworks, and actionable steps to achieve 10x impact in 2026`;
  }

  async function handleEnhancePrompt() {
    const rawInput = topic.trim();
    if (!rawInput) {
      toast("Please enter a rough idea or keywords to enhance first!", { icon: "💡" });
      return;
    }

    setEnhancingPrompt(true);
    try {
      const res = await fetch("/api/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": user?.userId || "" },
        body: JSON.stringify({
          topic: rawInput,
          type: "enhance_prompt",
          tone: selectedTone
        })
      });
      const data = await res.json();

      if (data && data.enhancedPrompt) {
        setTopic(data.enhancedPrompt);
        setEnhanceCount(c => c + 1);
        toast.success("✨ Prompt enhanced with viral angle! Add more keywords or click Generate AI.");
        return;
      }
      throw new Error("Fallback required");
    } catch (err) {
      const enhanced = smartEnhanceKeywords(rawInput, selectedTone, enhanceCount);
      setTopic(enhanced);
      setEnhanceCount(c => c + 1);
      toast.success("✨ Prompt enhanced! Add more keywords or click Generate AI.");
    } finally {
      setEnhancingPrompt(false);
    }
  }

  async function handleGenerate(customTopic, overrideLength, overrideType, overrideHashtags) {
    const allowed = checkPlanAccess({ action: "ai_generator", router, toast });
    if (!allowed) return;
    const promptToUse = customTopic || topic || title || "High Growth Social Strategy";
    const lengthToUse = overrideLength || selectedLength;
    const hashtagCountToUse = overrideHashtags || selectedHashtagCount;

    setGenerating(true);
    try {
      const res = await fetch("/api/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": user?.userId || "" },
        body: JSON.stringify({
          topic: promptToUse,
          platform: previewTab,
          length: lengthToUse,
          hashtagCount: hashtagCountToUse
        })
      });
      const data = await res.json();
      
      let gotData = false;
      if (data && !data.error) {
        if (data.title && overrideType !== "description" && overrideType !== "hashtags") {
          setTitle(data.title);
          gotData = true;
        }
        if (data.description && overrideType !== "title" && overrideType !== "hashtags") {
          setDescription(data.description);
          gotData = true;
        }
        if (data.hashtags && Array.isArray(data.hashtags) && data.hashtags.length > 0 && overrideType !== "title" && overrideType !== "description") {
          setTags(data.hashtags.map(t => t.replace(/^#/, '')).join(", "));
          gotData = true;
        }
      }

      if (!gotData) {
        throw new Error("Generation fallback required");
      }

      toast.success("AI text generated successfully!");
    } catch (err) {
      console.log("Using smart concept fallback generation:", err);
      const cleanPrompt = (promptToUse || "Social Media Strategy").trim();
      const lower = cleanPrompt.toLowerCase();

      let genTitle = "Transform Your Brand Reach with Next-Generation Social Automation";
      let genDesc = "";

      if (lower.includes("promosinal") || lower.includes("promo") || lower.includes("product") || lower.includes("application") || lower.includes("app") || lower.includes("video")) {
        genTitle = "Transform Your Brand Reach with Next-Generation Social Automation";
        if (lengthToUse === "short") {
          genDesc = 
            `Discover how our advanced publishing platform streamlines multi-channel distribution and automates content workflows.\n\n` +
            `Key Takeaways:\n` +
            `• Automated multi-channel post scheduling\n` +
            `• Real-time channel preview rendering\n` +
            `• High-converting AI caption and hashtag engine`;
        } else {
          genDesc = 
            `Elevate your brand presence with a modern social media management application built for digital creators and growth teams.\n\n` +
            `Core Strategic Features:\n` +
            `• Multi-Channel Automation: Draft, schedule, and publish content across Instagram, Facebook, YouTube, LinkedIn, and Twitter simultaneously.\n` +
            `• AI-Powered Content Engine: Instantly generate optimized headlines, structured captions, and targeted viral hashtags.\n` +
            `• High-Speed Media CDN: Upload and stream image and video assets seamlessly via integrated ImageKit hosting.\n` +
            `• Performance Intelligence: Track engagement metrics and optimize publishing schedules for maximum reach.\n\n` +
            `Implement these tools today to scale your online presence efficiently. Share your feedback in the comments below.`;
        }
      } else {
        const formattedTopic = cleanPrompt.replace(/(^\w|\s\w)/g, m => m.toUpperCase());
        genTitle = `Mastering ${formattedTopic}: Comprehensive Growth Framework`;
        genDesc = 
          `Building a strong digital presence with ${formattedTopic} requires a structured approach to content, engagement, and audience retention.\n\n` +
          `Key Strategic Pillars:\n` +
          `• Hook Audience Retention: Capture viewer attention in the first 3 seconds with compelling headlines and value offers.\n` +
          `• Structured Content Delivery: Format your captions with clear bullet points, actionable advice, and strong calls to action.\n` +
          `• Multi-Channel Consistency: Distribute high-resolution media across all active social platforms systematically.\n\n` +
          `Apply these steps to build lasting brand authority. What is your primary objective with ${formattedTopic}? Join the discussion below.`;
      }

      if (overrideType !== "description" && overrideType !== "hashtags") {
        setTitle(genTitle);
      }
      if (overrideType !== "title" && overrideType !== "hashtags") {
        setDescription(genDesc);
      }
      if (overrideType !== "title" && overrideType !== "description") {
        const fallbackTags = [
          "contentcreator", "socialgrowth", "aiautomation", "viralcontent", 
          "marketingtips", "leadgeneration", "businessgrowth", "instagramtips", 
          "reelsviral", "contentstrategy", "digitalcreator", "onlinebusiness", 
          "branding101", "growthhacks", "audiencebuilding"
        ].slice(0, hashtagCountToUse || 15);
        setTags(fallbackTags.join(", "));
      }
      toast.success("AI text generated successfully!");
    } finally {
      setGenerating(false);
    }
  }

  function handleInsertEmoji(emoji) {
    setDescription(prev => prev ? `${prev} ${emoji}` : emoji);
  }

  function handleMakeBold() {
    if (!description.trim()) {
      if (title.trim()) {
        setTitle(convertToUnicodeBold(title));
        toast.success("Converted headline to bold!");
      } else {
        toast("Enter text to convert to bold", { icon: "ℹ️" });
      }
      return;
    }
    const lines = description.split("\n");
    lines[0] = convertToUnicodeBold(lines[0]);
    setDescription(lines.join("\n"));
    toast.success("Converted first line to Unicode Bold!");
  }

  function handleMakeItalic() {
    if (!description.trim()) return;
    const lines = description.split("\n");
    lines[0] = convertToUnicodeItalic(lines[0]);
    setDescription(lines.join("\n"));
    toast.success("Converted first line to Unicode Italic!");
  }

  function handleAddHook() {
    const hooks = [
      "Stop scrolling if you want to scale your reach in 2026 👇",
      "Most creators get this completely wrong... here is the real truth:",
      "If you're not doing this right now, you're leaving growth on the table 🚨",
      "Here is the exact framework that changed our results completely 🔥",
      "The #1 mistake holding back 90% of brands right now:"
    ];
    const randomHook = hooks[Math.floor(Math.random() * hooks.length)];
    setDescription(prev => prev ? `${randomHook}\n\n${prev}` : randomHook);
    toast.success("Added viral hook!");
  }

  function handleAddCTA() {
    const ctas = [
      "\n\n💬 What are your thoughts on this? Join the discussion below!\n📌 Save this post so you don't lose it.",
      "\n\n🚀 Double tap if this helped you!\n📲 Share with a creator who needs this today.",
      "\n\n👇 Drop a '🔥' in the comments if you want the full step-by-step breakdown!\n📌 Bookmark for your next project."
    ];
    const randomCTA = ctas[Math.floor(Math.random() * ctas.length)];
    setDescription(prev => `${prev.trim()}${randomCTA}`);
    toast.success("Added high-converting CTA!");
  }

  function handleAddBullets() {
    if (!description.trim()) return;
    const lines = description.split("\n").filter(l => l.trim().length > 0);
    const bulleted = lines.map(l => l.startsWith("•") || l.match(/^\d+\./) ? l : `• ${l}`).join("\n");
    setDescription(bulleted);
    toast.success("Formatted into bullet points!");
  }

  function handleCopyCaption() {
    if (!description.trim()) {
      toast.error("No caption to copy");
      return;
    }
    navigator.clipboard.writeText(description);
    toast.success("Caption copied to clipboard!");
  }

  const activeHashtagGroup = hashtagGroups.find(g => g.id === selectedGroupId) || hashtagGroups[0] || null;

  function handleSelectHashtagGroup(groupId) {
    setSelectedGroupId(groupId);
    setShowAddTagInput(false);
    setShowCreateGroupInput(false);
  }

  function handleCreateGroup() {
    const cleanName = newGroupNameInput.trim();
    if (!cleanName) {
      toast.error("Please enter a group name");
      return;
    }
    const newGroup = {
      id: `grp_${Date.now()}`,
      name: cleanName,
      tags: []
    };
    const updated = [...hashtagGroups, newGroup];
    setHashtagGroups(updated);
    setSelectedGroupId(newGroup.id);
    try {
      localStorage.setItem("user_hashtag_groups", JSON.stringify(updated));
    } catch (e) {}
    setNewGroupNameInput("");
    setShowCreateGroupInput(false);
    toast.success(`📁 Created group "${cleanName}"! Now add your hashtags.`);
  }

  function handleDeleteGroup(groupId, e) {
    if (e) e.stopPropagation();
    const groupToDelete = hashtagGroups.find(g => g.id === groupId);
    if (!confirm(`Are you sure you want to delete "${groupToDelete?.name || 'this group'}"?`)) return;
    const updated = hashtagGroups.filter(g => g.id !== groupId);
    setHashtagGroups(updated);
    if (selectedGroupId === groupId) {
      setSelectedGroupId(updated[0]?.id || "");
    }
    try {
      localStorage.setItem("user_hashtag_groups", JSON.stringify(updated));
    } catch (e) {}
    toast.success("Group deleted");
  }

  function handleAddTagToCurrentGroup() {
    const clean = newSelfTagInput.replace(/^[#,]/, '').trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    
    if (activeHashtagGroup.tags.some(t => t.toLowerCase() === lower)) {
      toast.error("Tag already exists in this group");
      return;
    }
    
    const updatedGroups = hashtagGroups.map(g => {
      if (g.id === activeHashtagGroup.id) {
        return { ...g, tags: [...g.tags, clean] };
      }
      return g;
    });
    setHashtagGroups(updatedGroups);
    try {
      localStorage.setItem("user_hashtag_groups", JSON.stringify(updatedGroups));
    } catch (e) {}
    setNewSelfTagInput("");
    setShowAddTagInput(false);
    toast.success(`Added #${clean} to "${activeHashtagGroup.name}"!`);
  }

  function handleDeleteTagFromGroup(tagToDelete, e) {
    if (e) e.stopPropagation();
    const updatedGroups = hashtagGroups.map(g => {
      if (g.id === activeHashtagGroup.id) {
        return { ...g, tags: g.tags.filter(t => t !== tagToDelete) };
      }
      return g;
    });
    setHashtagGroups(updatedGroups);
    try {
      localStorage.setItem("user_hashtag_groups", JSON.stringify(updatedGroups));
    } catch (e) {}
    toast("Tag removed from group", { icon: "🗑️" });
  }

  function handleAddGroupToDescription() {
    if (!activeHashtagGroup || activeHashtagGroup.tags.length === 0) {
      toast.error("No hashtags in this group to add");
      return;
    }
    const formattedTags = activeHashtagGroup.tags.map(t => `#${t.replace(/^#/, '')}`).join(" ");
    setDescription(prev => {
      if (!prev || !prev.trim()) return formattedTags;
      return `${prev.trim()}\n\n${formattedTags}`;
    });
    toast.success(`➕ Added ${activeHashtagGroup.tags.length} hashtags from "${activeHashtagGroup.name}" to description!`);
  }


  async function handleIncreaseTitleLength() {
    toast("Generating long catchy title...", { icon: "✨" });
    await handleGenerate(topic || title || "Social Growth", "long", "title");
  }

  async function handleIncreaseCaptionLength() {
    toast("Expanding caption with 500+ word detailed guide & bullet points...", { icon: "📈" });
    await handleGenerate(topic || title || description || "Growth Strategy", "epic", "description");
  }

  function generateCopyrightText(bName = ownerBusiness, wApp = ownerWhatsapp, em = ownerEmail, web = ownerWebsite) {
    return `✅ CONTENT DECLARATION & FAIR USE

Under Section 107 of the Copyright Act 1976, fair use allows 
use of copyrighted material for criticism, comment, news reporting, 
teaching, scholarship, and research.

This content is:
✓ Original Creation (100%)
✓ Fair Use Applicable (if referenced)
✓ Properly Attributed
✓ Legally Compliant

BUSINESS: ${bName || "Kisan Groups"}
📞 WhatsApp: ${wApp || "63900 59995"}
📧 Email: ${em || "info@kisangroups.in"}
🌐 Website: ${web || "www.kisangroups.in"}

All rights belong to their respective owners.
#OriginalContent #CopyrightFree #FairUse`;
  }

  function handleSaveOwnerInfoAndInsert(mode = "append") {
    try {
      localStorage.setItem("c_owner_business", ownerBusiness);
      localStorage.setItem("c_owner_whatsapp", ownerWhatsapp);
      localStorage.setItem("c_owner_email", ownerEmail);
      localStorage.setItem("c_owner_website", ownerWebsite);
    } catch (e) {}

    const textToInsert = isDisclaimerTextCustomized && customDisclaimerText.trim()
      ? customDisclaimerText.trim()
      : generateCopyrightText(ownerBusiness, ownerWhatsapp, ownerEmail, ownerWebsite);

    if (mode === "append") {
      setDescription(prev => prev && prev.trim() ? `${prev.trim()}\n\n${textToInsert}` : textToInsert);
    } else {
      setDescription(textToInsert);
    }

    // Append copyright tags if not already present
    const copyrightTags = ["OriginalContent", "CopyrightFree", "FairUse"];
    setTags(prev => {
      if (!prev) return copyrightTags.join(", ");
      const existing = prev.split(",").map(t => t.trim().toLowerCase());
      const missing = copyrightTags.filter(t => !existing.includes(t.toLowerCase()));
      if (missing.length === 0) return prev;
      return `${prev}, ${missing.join(", ")}`;
    });

    setShowCopyrightModal(false);
    toast.success("✅ Free Copyright & Fair Use notice added to description!");
  }

  function handleDeclareMetaAudio() {
    const metaNotice = `\n\n🎵 META RIGHTS & AUDIO DECLARATION:\nOriginal commentary and transformative audio/visual production under Fair Use & Meta Creator Terms. Audio rights remain with respective licensors/creators.\n#OriginalAudio #MetaCreators #FairUse`;
    setDescription(prev => {
      if (prev && prev.includes("META RIGHTS & AUDIO DECLARATION")) return prev;
      return prev && prev.trim() ? `${prev.trim()}${metaNotice}` : metaNotice.trim();
    });
    toast.success("🎵 Meta Rights Manager audio clearance declaration added!");
  }

  function handleDeclareOriginalVoice() {
    const voiceNotice = `\n\n🎙️ ORIGINAL AUDIO DECLARATION:\nOriginal voice, commentary & spoken narration recorded and produced by creator. 100% original human speech cleared for all platforms.\n#OriginalAudio #OriginalVoice #CreatorVoice`;
    setDescription(prev => {
      if (prev && (prev.includes("ORIGINAL AUDIO DECLARATION") || prev.includes("Original voice"))) return prev;
      return prev && prev.trim() ? `${prev.trim()}${voiceNotice}` : voiceNotice.trim();
    });
    setShowAudioGuideModal(false);
    toast.success("🎙️ Original Voice & Speech declaration added! Audio risk set to LOW.");
  }

  function handleDeclareRoyaltyFreeMusic() {
    const musicNotice = `\n\n🎵 AUDIO / SOUNDTRACK CLEARANCE:\nSoundtrack licensed via Meta Sound Collection / YouTube Audio Library. Free for commercial & organic creator monetization.\n#MetaSoundCollection #RoyaltyFreeAudio #NoCopyrightMusic`;
    setDescription(prev => {
      if (prev && prev.includes("AUDIO / SOUNDTRACK CLEARANCE")) return prev;
      return prev && prev.trim() ? `${prev.trim()}${musicNotice}` : musicNotice.trim();
    });
    setShowAudioGuideModal(false);
    toast.success("🎵 Royalty-Free / Meta Sound Collection clearance added!");
  }

  function generateYouTubeDisputeText() {
    return `FORMAL DISPUTE UNDER SECTION 107 OF THE COPYRIGHT ACT 1976

To: YouTube Copyright Operations & Content ID Rights Holder
Video Title: ${title || "Original Video Production"}
Channel / Creator: ${ownerBusiness || "Content Creator"}
Contact: ${ownerEmail || "info@kisangroups.in"} | WhatsApp: ${ownerWhatsapp || "63900 59995"}

1. FAIR USE DOCTRINE & TRANSFORMATIVE PURPOSE:
This video constitutes a transformative work protected under Section 107 of the U.S. Copyright Act of 1976. Any audio or video material referenced is used strictly for commentary, criticism, news reporting, educational, or transformative analysis. The video adds significant original creative commentary, narration, and visual modification.

2. MARKET IMPACT ASSESSMENT:
This usage does not serve as a market substitute for the original copyrighted work and has zero negative economic impact on the copyright owner's primary commercial market.

3. GOOD FAITH STATEMENT:
I have a good faith belief that the material identified was flagged as a result of an automated Content ID algorithm error, misidentification, or failure to evaluate Fair Use legal exceptions. 

Please release the Content ID claim on this video immediately.

Authorized Representative: ${ownerBusiness || "Content Creator"}
Date: ${new Date().toLocaleDateString('en-GB')}`;
  }

  function generateMetaDisputeText() {
    return `OFFICIAL META RIGHTS MANAGER / INSTAGRAM AUDIO APPEAL

To: Meta Rights Operations / Audio Rights Holder
Post / Reel Title: ${title || "Original Creative Reel"}
Page / Account: ${ownerBusiness || "Creator"}
Contact: ${ownerEmail || "info@kisangroups.in"}

APPEAL BASIS: Original Audio & Transformative Creation
1. The audio / video in this post was created for transformative educational, commentary, or original promotional purposes in accordance with Meta's Community Guidelines and Creator Terms.
2. Any incidental background audio or reference sounds are used under Fair Use safe harbor principles and do not infringe on commercial reproduction rights.
3. Automated audio muting in this instance impairs original creator expression.

We request immediate restoration of original audio and removal of regional audio muting restrictions.

Verified by: ${ownerBusiness || "Creator"}
Date: ${new Date().toLocaleDateString('en-GB')}`;
  }

  function handleOpenDisputeModal(platform = "youtube") {
    setDisputePlatform(platform);
    if (platform === "youtube") {
      setCustomDisputeText(generateYouTubeDisputeText());
    } else {
      setCustomDisputeText(generateMetaDisputeText());
    }
    setShowDisputeModal(true);
  }

  async function handlePost(overrideMode) {
    if (posting) return;
    const allowed = checkPlanAccess({ action: "publish_post", router, toast });
    if (!allowed) return;
    const effectiveMode = overrideMode || publishMode;

    if (effectiveMode !== "draft" && selectedIds.length === 0) {
      toast.error("Please select at least 1 social channel!");
      return;
    }
    if (!title && !description && !file && !filePreview) {
      toast.error("Please add a title, caption, or media file before saving!");
      return;
    }

    setPosting(true);
    setProcessingAction(effectiveMode === "draft" ? "draft" : (effectiveMode === "schedule" ? "schedule" : "publish"));
    setResults(null);
    try {
      const activeUserId = user?.userId || getStoredUser()?.userId;

      // Determine final mediaUrl and mediaType
      let finalMediaUrl = filePreview || editingPost?.mediaUrl || null;
      let finalMediaType = isVideo ? "video" : (filePreview ? "image" : (editingPost?.mediaType || null));

      // UPDATE EXISTING DRAFT / POST
      if (editingPost && effectiveMode !== "now") {
        const res = await fetch("/api/post", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "x-user-id": activeUserId
          },
          body: JSON.stringify({
            postId: editingPost._id || editingPost.id,
            campaignName,
            action: effectiveMode === "now" ? "publish_now" : "update_draft",
            title: title || (effectiveMode === "draft" ? "Draft Post" : "Social Post"),
            description: description || "",
            tags: tags || "",
            accountIds: selectedIds,
            status: effectiveMode === "draft" ? "Draft" : (effectiveMode === "schedule" ? "Scheduled" : "Published"),
            ...(effectiveMode === "schedule" && scheduleDate ? { scheduledAt:new Date(`${scheduleDate}T${scheduleTime || "12:00"}:00`).toISOString() } : {}),
            mediaUrl: finalMediaUrl,
            mediaType: finalMediaType,
            disableComments: Boolean(disableComments),
            youtubeFormat,
            youtubePrivacy,
            youtubeMadeForKids: Boolean(youtubeMadeForKids),
            youtubeCategory,
            instagramPlacement,
            instagramShareToFeed: Boolean(instagramShareToFeed),
            facebookPlacement
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not update the post.");
        if (data.success || res.ok) {
          toast.success(effectiveMode === "draft" ? "Draft updated." : "Schedule updated.");
          setEditingPost(null);
          await fetchRecentPosts(activeUserId);
          return;
        }
      }

      // CREATE NEW POST / DRAFT
      if (effectiveMode === "now") {
        publishAbortControllerRef.current = new AbortController();
        setIsPublishCancelled(false);
        setPublishProgress({
          total: selectedIds.length,
          completed: 0,
          failed: 0,
          remaining: selectedIds.length,
          currentAccountId: selectedIds[0] || null,
          statusByAccount: selectedIds.reduce((acc, id) => ({ ...acc, [id]: "pending" }), {}),
          isFinished: false
        });
      }

      let res;
      const isHostedMedia = finalMediaUrl && (finalMediaUrl.startsWith("http://") || finalMediaUrl.startsWith("https://"));

      // If saving a draft, scheduling, or if media is already hosted on ImageKit, send fast lightweight JSON
      if (effectiveMode === "draft" || effectiveMode === "schedule" || isHostedMedia || !file) {
        const reqHeaders = {
          "Content-Type": "application/json",
          "x-user-id": activeUserId || ""
        };
        if (effectiveMode === "now") {
          reqHeaders["x-stream-progress"] = "true";
        }
        res = await fetch("/api/post", {
          method: "POST",
          headers: reqHeaders,
          signal: effectiveMode === "now" ? publishAbortControllerRef.current?.signal : undefined,
          body: JSON.stringify({
            postId: effectiveMode === "now" && editingPost ? editingPost._id || editingPost.id : undefined,
            campaignName,
            title: title || (effectiveMode === "draft" ? "Draft Post" : "Social Post"),
            description: description || "",
            tags: tags || "",
            accountIds: selectedIds,
            publishMode: effectiveMode,
            scheduledAt: effectiveMode === "schedule" && scheduleDate ? new Date(`${scheduleDate}T${scheduleTime || "12:00"}:00`).toISOString() : null,
            mediaUrl: finalMediaUrl,
            mediaType: finalMediaType,
            disableComments: Boolean(disableComments),
            youtubeFormat,
            youtubePrivacy,
            youtubeMadeForKids: Boolean(youtubeMadeForKids),
            youtubeCategory,
            instagramPlacement,
            instagramShareToFeed: Boolean(instagramShareToFeed),
            facebookPlacement
          })
        });
      } else {
        const form = new FormData();
        if (editingPost) form.append("postId", editingPost._id || editingPost.id);
        if (file) form.append("file", file);
        if (finalMediaUrl) form.append("mediaUrl", finalMediaUrl);
        if (finalMediaType) form.append("mediaType", finalMediaType);

        form.append("title", title || "Social Post");
        form.append("campaignName", campaignName);
        form.append("description", description || "");
        form.append("tags", tags || "");
        form.append("accountIds", JSON.stringify(selectedIds));
        form.append("publishMode", effectiveMode);
        form.append("disableComments", String(disableComments));
        form.append("youtubeFormat", youtubeFormat);
        form.append("youtubePrivacy", youtubePrivacy);
        form.append("youtubeMadeForKids", String(youtubeMadeForKids));
        form.append("youtubeCategory", youtubeCategory);
        form.append("instagramPlacement", instagramPlacement);
        form.append("instagramShareToFeed", String(instagramShareToFeed));
        form.append("facebookPlacement", facebookPlacement);

        const formHeaders = { "x-user-id": activeUserId || "" };
        if (effectiveMode === "now") {
          formHeaders["x-stream-progress"] = "true";
        }

        res = await fetch("/api/post", {
          method: "POST",
          body: form,
          headers: formHeaders,
          signal: effectiveMode === "now" ? publishAbortControllerRef.current?.signal : undefined
        });
      }

      // Check for streaming progress response
      const contentType = res.headers.get("content-type") || "";
      if (effectiveMode === "now" && contentType.includes("application/x-ndjson") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalResults = {};
        let isAbortedByUser = false;
        let finalStatus = null;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();

            for (const line of lines) {
              if (!line.trim()) continue;
              try {
                const evt = JSON.parse(line);
                if (evt.type === "channel_start") {
                  setPublishProgress(prev => ({
                    ...prev,
                    currentAccountId: evt.accountId,
                    statusByAccount: {
                      ...prev.statusByAccount,
                      [evt.accountId]: "publishing"
                    }
                  }));
                } else if (evt.type === "channel_progress") {
                  setPublishProgress(prev => ({
                    ...prev,
                    completed: evt.completedCount || 0,
                    failed: evt.failedCount || 0,
                    remaining: evt.remainingCount !== undefined ? evt.remainingCount : Math.max(0, (prev.total || 0) - (evt.completedCount + evt.failedCount)),
                    statusByAccount: {
                      ...prev.statusByAccount,
                      [evt.accountId]: evt.status === "pending" ? "awaiting" : evt.status
                    }
                  }));
                  if (evt.result) {
                    finalResults[evt.accountId] = evt.result;
                  }
                } else if (evt.type === "aborted") {
                  isAbortedByUser = true;
                  setIsPublishCancelled(true);
                  setPublishProgress(prev => ({
                    ...prev,
                    isFinished: true,
                    remaining: 0
                  }));
                } else if (evt.type === "complete") {
                  finalStatus = evt.status;
                  if (evt.results) finalResults = { ...finalResults, ...evt.results };
                  setPublishProgress(prev => ({
                    ...prev,
                    isFinished: true,
                    remaining: 0
                  }));
                }
              } catch (pErr) {
                console.warn("Stream line parse error:", pErr);
              }
            }
          }
        } catch (streamErr) {
          if (streamErr.name === "AbortError") {
            isAbortedByUser = true;
            setIsPublishCancelled(true);
          } else {
            console.error("Stream reading error:", streamErr);
          }
        }

        setResults(finalResults);
        setPublishProgress(prev => ({ ...prev, isFinished: true, remaining: 0 }));

        if (isAbortedByUser || isPublishCancelled) {
          toast.info("🛑 Publishing was canceled. Completed channels saved.");
        } else if (finalStatus === "Awaiting confirmation") toast("Submitted. Waiting for platform confirmation.");
        else if (finalStatus === "Published") toast.success("Post published to all selected channels.");
        else if (finalStatus === "Partial" || finalStatus === "Failed") toast.error("Publishing failed on one or more channels. Check the post details.");
        else toast.error("Publication could not be confirmed. Check post history before trying again.");

        await fetchRecentPosts(activeUserId);
        return;
      }

      let data = {};
      const rawText = await res.text().catch(() => "");
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch (jsonErr) {
        if (res.status === 413 || rawText.toLowerCase().includes("large") || rawText.toLowerCase().includes("entity")) {
          toast.error("File size too large for direct upload. ImageKit upload in progress.");
        } else {
          toast.error("Server communication error. Please try again.");
        }
        setPosting(false);
        return;
      }

      if (!res.ok || data.error) {
        toast.error(data.error || "Failed to publish or save post.");
        if (data.isExpired) {
          router.push("/billing");
        }
        return;
      }

      setResults(data.results);
      if (effectiveMode === "schedule") {
        toast.success("📅 Post scheduled successfully for " + scheduleDate);
      } else if (effectiveMode === "draft") {
        toast.success("📌 Post saved to drafts successfully!");
      } else {
        if (data.status === "Awaiting confirmation") {
          toast("Submitted. Waiting for platform confirmation.");
        } else if (data.status !== "Published") {
          toast.error("⚠️ Some channels failed to publish. Check details below.");
        } else {
          toast.success("🚀 Post published successfully to all channels!");
        }
      }
      // Instant update bottom list
      await fetchRecentPosts(activeUserId);
    } catch (err) {
      if (err?.name === "AbortError") {
        toast.info("🛑 Publishing aborted by user.");
      } else {
        toast.error(err?.message || "Failed to publish or save post.");
      }
    } finally {
      setPosting(false);
    }
  }

  const handleCancelPublish = () => {
    if (publishAbortControllerRef.current) {
      publishAbortControllerRef.current.abort();
      setIsPublishCancelled(true);
      setPublishProgress(prev => {
        const updated = { ...prev.statusByAccount };
        selectedIds.forEach(id => {
          if (!updated[id] || updated[id] === "pending" || updated[id] === "publishing") {
            updated[id] = "cancelled";
          }
        });
        return {
          ...prev,
          remaining: 0,
          isFinished: true,
          statusByAccount: updated
        };
      });
      toast.info("🛑 Publishing canceled. Remaining channels skipped.");
    }
  };

  // Live Count Calculations
  const titleCharCount = title.length;
  const titleWordCount = title.trim() ? title.trim().split(/\s+/).length : 0;
  const descCharCount = description.length;
  const descWordCount = description.trim() ? description.trim().split(/\s+/).length : 0;
  const hashtagCount = tags ? tags.split(",").map(t => t.trim()).filter(Boolean).length : 0;

  const hasYouTubeSelected = accounts.some(a => selectedIds.includes(a._id) && a.platform === "youtube");
  const hasInstagramSelected = accounts.some(a => selectedIds.includes(a._id) && a.platform === "instagram");
  const hasFacebookSelected = accounts.some(a => selectedIds.includes(a._id) && a.platform === "facebook");

  return (
    <div className="space-y-7 max-w-[1600px] w-full mx-auto px-3 sm:px-6 lg:px-8 font-sans">
      
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-slate-950 tracking-tight">
            Social Post Composer
          </h1>
          <p className="text-xs lg:text-sm text-slate-600 mt-1 font-normal">
            Compose multimedia posts, craft AI captions, preview live, and publish across your channels.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setEditingPost(null);
              setTitle("");
              setDescription("");
              setTags("");
              setTopic("");
              setYoutubeFormat("auto");
              setYoutubePrivacy("public");
              setYoutubeMadeForKids(false);
              setYoutubeCategory("22");
              setInstagramPlacement("reels");
              setInstagramShareToFeed(true);
              setFacebookPlacement("reels_video");
              setVideoDimensions(null);
              removeFile();
              toast.success("Composer cleared");
            }}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-all shadow-2xs cursor-pointer"
          >
            Clear Form
          </button>
        </div>
      </div>

      {/* Active Edit Mode Banner */}
      {editingPost && (
        <div className="p-4 rounded-2xl bg-indigo-50 border-2 border-indigo-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-indigo-950 shadow-sm animate-in fade-in duration-200">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white font-bold shrink-0">
              <Edit3 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-700 bg-indigo-200/70 px-2 py-0.5 rounded-md">
                  Editing Mode Active
                </span>
                <span className="text-xs text-indigo-800 font-medium">• Changes will update this saved draft</span>
              </div>
              <h4 className="text-sm font-bold text-indigo-950 truncate max-w-lg mt-0.5">
                "{editingPost.title || "Untitled Draft"}"
              </h4>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingPost(null);
              setTitle("");
              setDescription("");
              setTags("");
              removeFile();
              toast("Cancelled edit mode", { icon: "🧹" });
            }}
            className="px-3.5 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold text-slate-700 hover:bg-slate-100 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            Cancel Editing
          </button>
        </div>
      )}

      {/* Adaptive Responsive Studio Layout: spacious 2-col on laptop, balanced 3-col on 2xl */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        
        {/* COLUMN 1: CONTENT EDITOR & AI */}
        <div className="lg:col-span-7 2xl:col-span-5 min-w-0 rounded-2xl border border-[#E9EAF3] bg-white p-5 sm:p-6 shadow-2xs space-y-6">
          
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-indigo-600" />
                <span>1. Content & Creative Studio</span>
              </h2>
              <p className="text-[11px] text-slate-500 font-normal mt-0.5">
                Design viral copy, attach high-res media, and optimize for multi-channel reach.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-semibold text-[#5145E5] bg-[#F1F0FF] px-2.5 py-1 rounded-full border border-[#E4E2FF] whitespace-nowrap">
                Step 1 of 3
              </span>
            </div>
          </div>

          {/* Studio Content Engine Box with Configurable Controls & Tone Selector */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#F7F8FC] border border-[#E9EAF3] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#17172E]">
                <Sliders className="w-4 h-4 text-[#5145E5]" />
                <span>Content &amp; Caption Studio Engine</span>
              </div>
              <span className="text-[10.5px] font-semibold text-[#5145E5] uppercase tracking-wider bg-[#F1F0FF] px-2.5 py-1 rounded-full border border-[#E4E2FF] whitespace-nowrap shrink-0">
                Studio Generator
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <input
                  type="text"
                  placeholder="Enter raw idea, keywords or topic (e.g. Kisan fertilizer offers, Organic growth hack)..."
                  value={topic}
                  onChange={e => setTopic(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleGenerate()}
                  className="w-full h-11 pl-3.5 pr-8 rounded-xl bg-white border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100 transition-all placeholder:text-slate-400 shadow-2xs"
                />
                {topic && (
                  <button
                    type="button"
                    onClick={() => setTopic("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    title="Clear prompt text"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* ENHANCE PROMPT BUTTON (With Professional Icon) */}
              <button
                type="button"
                onClick={handleEnhancePrompt}
                disabled={enhancingPrompt || generating}
                className="px-3.5 h-11 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-purple-600 hover:from-violet-500 hover:to-indigo-500 active:scale-95 text-white font-extrabold text-xs shadow-md shadow-indigo-500/20 border border-violet-400/40 transition-all cursor-pointer flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
                title="Prompt Enhancer: Click to turn keywords into a viral creative prompt. Add new words and click again to re-enhance!"
              >
                {enhancingPrompt ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-white" />
                ) : (
                  <TrendingUp className="w-4 h-4 text-white" />
                )}
                <span>{enhancingPrompt ? "Enhancing..." : "Enhance Prompt"}</span>
              </button>

              {/* GENERATE CONTENT BUTTON (With Professional Icon) */}
              <button
                type="button"
                onClick={() => handleGenerate()}
                disabled={generating || enhancingPrompt}
                className="px-4 h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {generating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5 fill-white" />}
                <span>{generating ? "Generating..." : "Generate Content"}</span>
              </button>
            </div>


            {/* Configurable Generation Options (Length & Hashtags) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-indigo-100/80">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-indigo-950">Length:</span>
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { id: "short", label: "Punchy (50w)" },
                    { id: "medium", label: "Standard (100w)" },
                    { id: "long", label: "Detailed (300+w)" },
                  ].map(l => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setSelectedLength(l.id)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        selectedLength === l.id
                          ? "bg-indigo-600 text-white shadow-2xs"
                          : "bg-white text-slate-700 hover:bg-indigo-50 border border-slate-200"
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-indigo-950">Tags:</span>
                <div className="flex items-center gap-1">
                  {[5, 15, 25, 30].map(cnt => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setSelectedHashtagCount(cnt)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer ${
                        selectedHashtagCount === cnt
                          ? "bg-indigo-600 text-white shadow-2xs"
                          : "bg-white text-slate-700 hover:bg-indigo-50 border border-slate-200"
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Media File Upload Area (ImageKit Enabled) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-900 flex items-center gap-2">
                <span>Media Attachment (Photo or Video)</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-violet-100 text-violet-700 border border-violet-200">
                  ImageKit CDN
                </span>
              </label>
              {filePreview && (
                <button
                  type="button"
                  onClick={removeFile}
                  className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> Remove File
                </button>
              )}
            </div>

            {uploadingMedia ? (
              <div className="border-2 border-slate-200 rounded-2xl p-8 text-center bg-violet-50/50 space-y-3">
                <RefreshCw className="w-8 h-8 text-violet-600 animate-spin mx-auto" />
                <p className="text-xs font-bold text-slate-900">Uploading media to ImageKit CDN...</p>
                <p className="text-[11px] text-slate-500">Optimizing photo & video for ultra-fast social delivery</p>
              </div>
            ) : filePreview ? (
              <>
              <div className="relative rounded-2xl overflow-hidden border-2 border-slate-200 bg-slate-900 group max-h-72 flex items-center justify-center">
                {isVideo ? (
                  <video 
                    ref={videoPreviewRef}
                    key={filePreview}
                    src={formatImageKitUrl(filePreview, true)} 
                    controls 
                    playsInline
                    preload="auto"
                    crossOrigin="anonymous"
                    onLoadedMetadata={(e) => {
                      const w = e.target.videoWidth;
                      const h = e.target.videoHeight;
                      const d = e.target.duration;
                      const isVertical = h > w;
                      const isShortsCompatible = isVertical && (!d || d <= 180);
                      setVideoDimensions({ width: w, height: h, duration: d, isVertical, isShortsCompatible });
                    }}
                    className="w-full max-h-68 object-contain" 
                  />
                ) : (
                  <img ref={imagePreviewRef} src={filePreview} alt="Preview" className="w-full max-h-68 object-contain" crossOrigin="anonymous" />
                )}
                <button
                  type="button"
                  onClick={removeFile}
                  className="absolute top-3 right-3 p-1.5 rounded-full bg-slate-900/80 hover:bg-rose-600 text-white transition-all shadow-md cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="absolute bottom-2 left-2 px-2.5 py-1 rounded-md bg-slate-950/80 backdrop-blur-xs text-white text-[10px] font-bold flex items-center gap-1">
                  <span>{isVideo ? "📹 Video Asset" : "🖼️ Image Asset"}</span>
                </div>
              </div>
              {isVideo && videoDimensions && (
                <div className="mt-1.5 flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
                  <div className="flex items-center gap-1.5">
                    <FileVideo className="w-3.5 h-3.5 text-indigo-600" />
                    <span>
                      {videoDimensions.width}x{videoDimensions.height} ({videoDimensions.isVertical ? "9:16 Vertical" : "16:9 Landscape"}) • {Math.round(videoDimensions.duration || 0)}s
                    </span>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    videoDimensions.isShortsCompatible 
                      ? "bg-emerald-100 text-emerald-800 border border-emerald-200" 
                      : "bg-blue-100 text-blue-800 border border-blue-200"
                  }`}>
                    {videoDimensions.isShortsCompatible ? "⚡ Shorts & Reels Ready" : "🎬 Standard Video"}
                  </span>
                </div>
              )}
              </>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-300 hover:border-indigo-500 rounded-2xl p-6 sm:p-7 text-center bg-slate-50/50 hover:bg-indigo-50/30 transition-all cursor-pointer space-y-2 group"
              >
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center mx-auto group-hover:scale-110 transition-transform">
                  <UploadCloud className="w-6 h-6 stroke-[2]" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">Click or drag & drop media here</p>
                  <p className="text-[11px] text-slate-500 font-normal mt-0.5">
                    Supports MP4, MOV, PNG, JPG (Hosted live via ImageKit CDN)
                  </p>
                </div>
                <button
                  type="button"
                  className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-bold shadow-2xs group-hover:border-indigo-400 cursor-pointer"
                >
                  Browse Computer
                </button>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>


          <ContentSafetyScanner file={file} filePreview={filePreview} title={title} description={description} tags={tags} selectedIds={selectedIds} onCaptionChange={setDescription} onMediaReplace={replaceScannedImage} />

          {/* Post Title with Character & Word Count Badge & AI Enhancement Buttons */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <span>Post Title / Headline</span>
                <span className="text-[10px] text-slate-400 font-normal">(YouTube, FB & LinkedIn)</span>
              </label>
              <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-slate-500">
                <span className={`px-2 py-0.5 rounded border ${titleCharCount > 100 ? "bg-amber-100 text-amber-800 border-amber-300 font-extrabold" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
                  {titleCharCount}/100 chars
                </span>
                <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200">{titleWordCount} words</span>
              </div>
            </div>
            <input
              type="text"
              placeholder="Enter an engaging headline or video title..."
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100 transition-all shadow-2xs placeholder:text-slate-400"
            />
          </div>

          {/* Caption & Content Studio with Rich Quick-Formatting Bar */}
          <label className="block text-xs font-semibold text-slate-800">Campaign (optional)
            <input value={campaignName} maxLength={120} onChange={e=>setCampaignName(e.target.value)}
              placeholder="Group related posts in your calendar" className="mt-1 block h-11 w-full rounded-xl border px-3 text-sm"/>
          </label>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-900">Caption & Content Studio</label>
                {/* HIGH VISIBILITY FREE COPYRIGHT BUTTON */}
                <button
                  type="button"
                  onClick={() => {
                    if (!isDisclaimerTextCustomized) {
                      setCustomDisclaimerText(generateCopyrightText());
                    }
                    setShowCopyrightModal(true);
                  }}
                  className="relative group overflow-hidden px-3 py-1 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 hover:from-emerald-500 hover:to-teal-500 text-white text-[11px] font-black shadow-md hover:shadow-lg shadow-emerald-600/30 border border-emerald-400/40 flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 animate-pulse hover:animate-none"
                  title="Click to edit owner details and add Free Copyright & Fair Use declaration"
                >
                  <span className="flex h-2 w-2 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-90"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-white"></span>
                  </span>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-100" />
                  <span>🛡️ Free Copyright Notice</span>
                  <span className="text-[9.5px] bg-emerald-950/40 px-1.5 py-0.5 rounded text-emerald-200 border border-emerald-400/30 font-bold">
                    Edit & Add
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[10.5px] font-bold">
                <span className={`px-2 py-0.5 rounded border ${descCharCount > 2200 ? "bg-rose-100 text-rose-700 border-rose-300 font-extrabold" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
                  {descCharCount}/2,200 chars
                </span>
                <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200">
                  {descWordCount} words
                </span>
              </div>
            </div>

            {/* Quick Formatting & Emoji Toolbar (Above Textarea) */}
            <div className="p-2 rounded-t-xl bg-slate-50 border border-b-0 border-slate-300 flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 overflow-x-auto">
                {["🔥", "🚀", "💡", "👇", "💼", "📈", "🎯", "❤️", "💬", "📌"].map(emoji => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleInsertEmoji(emoji)}
                    className="w-7 h-7 rounded-md hover:bg-white text-xs flex items-center justify-center transition-all cursor-pointer hover:shadow-2xs"
                    title={`Insert ${emoji}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (!isDisclaimerTextCustomized) {
                      setCustomDisclaimerText(generateCopyrightText());
                    }
                    setShowCopyrightModal(true);
                  }}
                  className="px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-[10.5px] font-bold text-emerald-800 shadow-2xs flex items-center gap-1 cursor-pointer transition-all"
                  title="Edit & Insert Free Copyright & Fair Use Notice"
                >
                  <ShieldCheck className="w-3 h-3 text-emerald-600" />
                  <span>🛡️ Free Copyright</span>
                </button>
                <button
                  type="button"
                  onClick={handleMakeBold}
                  className="px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-[10.5px] font-black text-slate-800 shadow-2xs cursor-pointer"
                  title="Convert First Line / Headline to Unicode Bold"
                >
                  𝗕 Bold
                </button>
                <button
                  type="button"
                  onClick={handleMakeItalic}
                  className="px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-[10.5px] font-bold italic text-slate-800 shadow-2xs cursor-pointer"
                  title="Convert First Line to Unicode Italic"
                >
                  𝘐 Italic
                </button>
                <button
                  type="button"
                  onClick={handleCopyCaption}
                  className="px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-[10.5px] font-bold text-slate-700 shadow-2xs flex items-center gap-1 cursor-pointer"
                  title="Copy caption to clipboard"
                >
                  <Copy className="w-3 h-3 text-slate-500" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDescription("")}
                  className="px-2 py-1 rounded-md bg-white hover:bg-rose-50 border border-slate-200 text-[10.5px] font-bold text-rose-600 shadow-2xs cursor-pointer"
                  title="Clear caption text"
                >
                  Clear
                </button>
              </div>
            </div>

            <textarea
              rows={8}
              placeholder="Write your post caption, hook, insights, bullet points, and call to action..."
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="w-full p-3.5 rounded-b-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100 transition-all shadow-2xs placeholder:text-slate-400 resize-none leading-relaxed"
            />
          </div>

          {/* Hashtags & Tags with Dedicated Self Tags Box & Trending Cloud */}
          <div className="space-y-3 pt-1 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Hash className="w-3.5 h-3.5 text-indigo-600" />
                <span>Hashtags & SEO Discovery</span>
              </label>
              <span className="text-[10.5px] font-bold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded border border-indigo-200">
                {hashtagCount} hashtags active
              </span>
            </div>
            <input
              type="text"
              placeholder="e.g. socialgrowth, contentcreator, viralpost, marketingtips"
              value={tags}
              onChange={e => setTags(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100 transition-all shadow-2xs placeholder:text-slate-400"
            />

            {/* DEDICATED HASHTAG GROUPS (ONLY GROUP & ADD TO DESCRIPTION) */}
            <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-br from-slate-50 via-indigo-50/30 to-slate-50 border border-slate-200 space-y-3 shadow-2xs">
              {/* Header with Title and Primary Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-xl bg-indigo-600 text-white flex items-center justify-center text-xs font-black shadow-2xs">
                    <Tag className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                      <span>Hashtag Groups</span>
                    </h4>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowCreateGroupInput(!showCreateGroupInput)}
                    className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-300 text-slate-700 text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                    title="Create a new hashtag group"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-indigo-600" />
                    <span>+ New Group</span>
                  </button>

                  {activeHashtagGroup && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowAddTagInput(!showAddTagInput)}
                        className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-300 text-slate-700 text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                        title="Add hashtag to selected group"
                      >
                        <Plus className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Add Tag</span>
                      </button>

                      {/* 1-CLICK ADD TO DESCRIPTION */}
                      <button
                        type="button"
                        onClick={handleAddGroupToDescription}
                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black shadow-sm hover:shadow-emerald-600/30 flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 border border-emerald-400/30"
                        title="Add all hashtags of this selected group directly to caption description"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                        <span>Add Group to Description</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Inline Create New Group Form */}
              {showCreateGroupInput && (
                <div className="flex items-center gap-1.5 p-2 rounded-xl bg-white border border-indigo-200 shadow-2xs animate-in fade-in duration-200">
                  <input
                    type="text"
                    placeholder="Enter group name (e.g. Products, Viral Shorts, Tech)..."
                    value={newGroupNameInput}
                    onChange={e => setNewGroupNameInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && handleCreateGroup()}
                    className="flex-1 h-8 px-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-600"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={handleCreateGroup}
                    className="px-3 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer transition-all shrink-0"
                  >
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateGroupInput(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Inline Add Tag to Current Group Form */}
              {showAddTagInput && activeHashtagGroup && (
                <div className="flex items-center gap-1.5 p-2 rounded-xl bg-white border border-indigo-200 shadow-2xs animate-in fade-in duration-200">
                  <input
                    type="text"
                    placeholder={`Enter tag to add into "${activeHashtagGroup.name}" (e.g. marketing, viral)...`}
                    value={newSelfTagInput}
                    onChange={e => setNewSelfTagInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && handleAddTagToCurrentGroup()}
                    className="flex-1 h-8 px-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-600"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={handleAddTagToCurrentGroup}
                    className="px-3 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer transition-all shrink-0"
                  >
                    Add Tag
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddTagInput(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Empty State when 0 Groups Exist */}
              {hashtagGroups.length === 0 ? (
                <div className="py-6 px-4 text-center rounded-xl bg-white border border-dashed border-slate-300 space-y-1.5">
                  <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                    <Tag className="w-4 h-4" />
                  </div>
                  <p className="text-xs font-bold text-slate-800">No hashtag groups created yet</p>
                  <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                    Click <strong>"+ New Group"</strong> to create your custom hashtag group and add it to your post description with 1 click.
                  </p>
                </div>
              ) : (
                <>
                  {/* Horizontal Scrollable Group Tabs with distinct spacing and badge */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 custom-scrollbar">
                    {hashtagGroups.map(group => {
                      const isSelected = activeHashtagGroup && group.id === activeHashtagGroup.id;
                      return (
                        <div
                          key={group.id}
                          onClick={() => handleSelectHashtagGroup(group.id)}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 select-none shadow-2xs ${
                            isSelected
                              ? "bg-indigo-600 text-white border-indigo-700 shadow-sm shadow-indigo-600/20"
                              : "bg-white hover:bg-indigo-50/80 text-slate-700 border-slate-300 hover:border-indigo-300"
                          }`}
                        >
                          <span>{group.name}</span>
                          <span className={`text-[10.5px] px-2 py-0.5 rounded-full font-bold border ml-1 ${
                            isSelected ? "bg-white/20 text-white border-white/30" : "bg-slate-100 text-slate-600 border-slate-200"
                          }`}>
                            ({group.tags.length})
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteGroup(group.id, e)}
                            className={`p-0.5 rounded hover:bg-black/10 transition-colors cursor-pointer ml-1 ${
                              isSelected ? "text-indigo-200 hover:text-white" : "text-slate-400 hover:text-rose-600"
                            }`}
                            title="Delete group"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Tags Inside Selected Group */}
                  {activeHashtagGroup && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {activeHashtagGroup.tags.length === 0 ? (
                        <p className="text-xs text-slate-400 italic py-1">
                          No hashtags in "{activeHashtagGroup.name}" yet. Click "Add Tag" above to add hashtags.
                        </p>
                      ) : (
                        activeHashtagGroup.tags.map(tag => (
                          <div
                            key={tag}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 shadow-2xs"
                          >
                            <span className="text-indigo-600 font-bold">#{tag}</span>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteTagFromGroup(tag, e)}
                              className="w-3.5 h-3.5 rounded flex items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer transition-colors"
                              title="Delete from this group"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

        </div>

        {/* COLUMN 2: LIVE PREVIEW STUDIO */}
        <div className="lg:col-span-5 2xl:col-span-4 min-w-0 rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-2xs space-y-4">
          
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9EAF3] pb-3">
            <h2 className="text-sm font-semibold text-[#17172E]">2. Live Channel Preview</h2>
            <span className="text-[11px] font-semibold text-[#5145E5] bg-[#F1F0FF] px-2.5 py-0.5 rounded-full border border-[#5145E5]/20 whitespace-nowrap">
              Real-time Rendering
            </span>
          </div>

          {/* Platform Switcher Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3]">
            {["instagram", "facebook", "youtube", "linkedin", "twitter", "pinterest"].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPreviewTab(p)}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-all flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap capitalize ${
                  previewTab === p
                    ? "bg-[#F1F0FF] text-[#5145E5] border border-[#E4E2FF]"
                    : "text-[#667085] hover:text-[#17172E]"
                }`}
              >
                <PlatformIcon platform={p} className="w-3.5 h-3.5 shrink-0" />
                <span className="capitalize">{p}</span>
              </button>
            ))}
          </div>

          {/* Platform-Specific Mockup Rendering */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3 shadow-inner">
            
            {/* INSTAGRAM PREVIEW */}
            {previewTab === "instagram" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between bg-white p-2.5 rounded-xl border border-slate-200/80 shadow-2xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                      {user?.name ? user.name.slice(0, 2).toUpperCase() : "IG"}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 truncate">{user?.name ? user.name.toLowerCase().replace(/\s+/g, '') : "creator_hub"}</h4>
                      <p className="text-[10px] text-slate-400">Instagram Feed • Just Now</p>
                    </div>
                  </div>
                  <MoreHorizontal className="w-4 h-4 text-slate-400" />
                </div>

                <div className="rounded-xl overflow-hidden bg-slate-900 border border-slate-200/90 aspect-square flex items-center justify-center relative group">
                  {filePreview ? (
                    isVideo ? (
                      <video 
                        key={"ig-" + filePreview} 
                        src={formatImageKitUrl(filePreview, true)} 
                        controls 
                        playsInline
                        preload="auto"
                        crossOrigin="anonymous"
                        className="w-full h-full object-cover" 
                      />
                    ) : (
                      <img src={filePreview} alt="Live Preview" className="w-full h-full object-cover" />
                    )
                  ) : (
                    <div className="text-center p-6 space-y-2 text-slate-400">
                      <PlatformIcon platform="instagram" className="w-8 h-8 mx-auto text-rose-500" />
                      <p className="text-xs font-medium text-slate-300">Add photo/video to preview on Instagram</p>
                    </div>
                  )}
                </div>

                <div className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs space-y-2">
                  <div className="flex items-center justify-between text-slate-700">
                    <div className="flex items-center gap-3">
                      <Heart className="w-4 h-4 hover:text-rose-500 cursor-pointer transition-colors" />
                      <MessageCircle className="w-4 h-4 hover:text-indigo-600 cursor-pointer transition-colors" />
                      <Share2 className="w-4 h-4 hover:text-indigo-600 cursor-pointer transition-colors" />
                    </div>
                    <Bookmark className="w-4 h-4 hover:text-amber-500 cursor-pointer transition-colors" />
                  </div>
                  <div className="text-[11px] font-bold text-slate-900">1,482 likes</div>
                  <div className="text-xs text-slate-800 leading-relaxed font-normal whitespace-pre-wrap">
                    <span className="font-bold mr-1 text-slate-900">{user?.name ? user.name.toLowerCase().replace(/\s+/g, '') : "creator_hub"}</span>
                    {title && <span className="font-bold block text-slate-950 mb-0.5">{title}</span>}
                    {description ? renderFormattedHashtags(description, "text-indigo-600 font-semibold hover:underline cursor-pointer") : <span className="text-slate-400 italic">Your Instagram caption will render here...</span>}
                  </div>
                  {tags && (
                    <div className="text-[11px] font-semibold text-indigo-600">
                      {tags.split(",").map(t => `#${t.trim().replace(/^#/, '')}`).join(" ")}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* FACEBOOK PREVIEW */}
            {previewTab === "facebook" && (
              <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                      {user?.name ? user.name.slice(0, 2).toUpperCase() : "FB"}
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">{user?.name || "Official Brand Page"}</h4>
                      <p className="text-[10px] text-slate-400 flex items-center gap-1">
                        Just Now • <Globe className="w-3 h-3" />
                      </p>
                    </div>
                  </div>
                  <MoreHorizontal className="w-4 h-4 text-slate-400" />
                </div>

                <div className="text-xs text-slate-800 leading-relaxed font-normal whitespace-pre-wrap">
                  {title && <h4 className="font-bold text-slate-950 text-sm mb-1">{title}</h4>}
                  {description ? renderFormattedHashtags(description, "text-blue-600 font-semibold hover:underline cursor-pointer") : <span className="text-slate-400 italic">Your Facebook post text will render here...</span>}
                </div>

                {filePreview && (
                  <div className="rounded-xl overflow-hidden bg-slate-900 max-h-64 flex items-center justify-center">
                    {isVideo ? (
                      <video 
                        key={"fb-" + filePreview} 
                        src={formatImageKitUrl(filePreview, true)} 
                        controls 
                        playsInline
                        preload="auto"
                        crossOrigin="anonymous"
                        className="w-full max-h-60 object-contain" 
                      />
                    ) : (
                      <img src={filePreview} alt="FB Media" className="w-full max-h-60 object-cover" />
                    )}
                  </div>
                )}

                <div className="flex items-center justify-around pt-2 border-t border-slate-100 text-slate-600 text-xs font-bold">
                  <button className="flex items-center gap-1.5 hover:text-blue-600"><ThumbsUp className="w-4 h-4" /> Like</button>
                  <button className="flex items-center gap-1.5 hover:text-blue-600"><MessageCircle className="w-4 h-4" /> Comment</button>
                  <button className="flex items-center gap-1.5 hover:text-blue-600"><Share2 className="w-4 h-4" /> Share</button>
                </div>
              </div>
            )}

            {/* YOUTUBE PREVIEW */}
            {previewTab === "youtube" && (
              <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs space-y-3">
                {(youtubeFormat === "shorts" || (youtubeFormat === "auto" && videoDimensions?.isVertical)) ? (
                  /* SHORTS 9:16 VERTICAL MOCKUP */
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                        <span className="text-xs font-black text-slate-900 tracking-wide">YouTube Shorts Player</span>
                      </div>
                      <span className="text-[10px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-200">
                        9:16 Shorts
                      </span>
                    </div>

                    <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[9/16] max-h-96 mx-auto flex items-center justify-center border border-slate-800 shadow-md group">
                      {filePreview ? (
                        isVideo ? (
                          <video 
                            key={"yt-short-" + filePreview} 
                            src={formatImageKitUrl(filePreview, true)} 
                            controls 
                            playsInline
                            preload="auto"
                            crossOrigin="anonymous"
                            className="w-full h-full object-cover" 
                          />
                        ) : (
                          <img src={filePreview} alt="Shorts Media" className="w-full h-full object-cover" />
                        )
                      ) : (
                        <div className="text-center p-6 space-y-2 text-slate-400">
                          <PlatformIcon platform="youtube" className="w-10 h-10 mx-auto text-red-600" />
                          <p className="text-xs font-medium text-slate-300">Upload 9:16 video to preview YouTube Shorts</p>
                        </div>
                      )}

                      {/* Shorts Overlay Badges & Controls */}
                      <div className="absolute top-3 left-3 bg-red-600/90 text-white text-[10px] font-black px-2 py-0.5 rounded-md shadow-sm">
                        #Shorts
                      </div>

                      {/* Right Floating Interaction Bar */}
                      <div className="absolute right-2 bottom-12 flex flex-col items-center gap-3 text-white">
                        <div className="flex flex-col items-center">
                          <div className="p-2 rounded-full bg-black/40 hover:bg-black/60 transition-colors">
                            <ThumbsUp className="w-4 h-4 fill-white" />
                          </div>
                          <span className="text-[9px] font-bold mt-0.5">84K</span>
                        </div>
                        <div className="flex flex-col items-center">
                          <div className="p-2 rounded-full bg-black/40 hover:bg-black/60 transition-colors">
                            <MessageCircle className="w-4 h-4 fill-white" />
                          </div>
                          <span className="text-[9px] font-bold mt-0.5">1.2K</span>
                        </div>
                        <div className="flex flex-col items-center">
                          <div className="p-2 rounded-full bg-black/40 hover:bg-black/60 transition-colors">
                            <Share2 className="w-4 h-4" />
                          </div>
                          <span className="text-[9px] font-bold mt-0.5">Share</span>
                        </div>
                      </div>

                      {/* Bottom Channel Overlay */}
                      <div className="absolute bottom-2 left-2 right-12 text-white space-y-1 text-left p-1">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-full bg-red-600 text-[10px] font-bold flex items-center justify-center">
                            {user?.name ? user.name.slice(0, 1).toUpperCase() : "YT"}
                          </div>
                          <span className="text-[11px] font-bold truncate">@{user?.name ? user.name.toLowerCase().replace(/\s+/g, '') : "channel"}</span>
                          <button className="px-2 py-0.5 bg-red-600 text-white text-[9px] font-bold rounded-full">Subscribe</button>
                        </div>
                        <p className="text-[11px] font-semibold line-clamp-2 drop-shadow-sm">
                          {title || "Enter video title..."} {title && !title.toLowerCase().includes("#shorts") && "#Shorts"}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* STANDARD 16:9 LANDSCAPE PLAYER */
                  <div className="space-y-3">
                    <div className="rounded-xl overflow-hidden bg-slate-950 aspect-video flex items-center justify-center relative group">
                      {filePreview ? (
                        isVideo ? (
                          <video 
                            key={"yt-long-" + filePreview} 
                            src={formatImageKitUrl(filePreview, true)} 
                            controls 
                            playsInline
                            preload="auto"
                            crossOrigin="anonymous"
                            className="w-full h-full object-contain" 
                          />
                        ) : (
                          <div className="relative w-full h-full">
                            <img src={filePreview} alt="YouTube Thumbnail" className="w-full h-full object-cover" />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                              <div className="w-12 h-12 rounded-full bg-red-600 text-white flex items-center justify-center shadow-lg">
                                <Play className="w-6 h-6 fill-white ml-0.5" />
                              </div>
                            </div>
                          </div>
                        )
                      ) : (
                        <div className="text-center p-6 space-y-2 text-slate-400">
                          <PlatformIcon platform="youtube" className="w-10 h-10 mx-auto text-red-600" />
                          <p className="text-xs font-medium text-slate-300">Upload video to preview YouTube Player</p>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <h4 className="text-xs font-bold text-slate-900 leading-snug">
                        {title || "Enter Video Title above..."}
                      </h4>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pb-2 border-b border-slate-100">
                        <span>{user?.name || "YouTube Channel"} • 0 views • Just now</span>
                        <button className="px-2.5 py-1 rounded-full bg-red-600 text-white font-bold text-[10px]">Subscribe</button>
                      </div>
                      <p className="text-[11.5px] text-slate-600 line-clamp-3 leading-relaxed whitespace-pre-wrap">
                        {description ? renderFormattedHashtags(description, "text-blue-600 font-medium hover:underline cursor-pointer") : "Video description text will render here..."}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* LINKEDIN PREVIEW */}
            {previewTab === "linkedin" && (
              <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-blue-700 text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {user?.name ? user.name.slice(0, 2).toUpperCase() : "IN"}
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">{user?.name || "Professional Creator"}</h4>
                    <p className="text-[10px] text-slate-500">Industry Leader • Just Now • 🌐</p>
                  </div>
                </div>

                <div className="text-xs text-slate-800 leading-relaxed font-normal whitespace-pre-wrap">
                  {title && <h4 className="font-bold text-slate-950 text-xs mb-1">{title}</h4>}
                  {description ? renderFormattedHashtags(description, "text-blue-700 font-semibold hover:underline cursor-pointer") : <span className="text-slate-400 italic">LinkedIn professional copy will render here...</span>}
                </div>

                {filePreview && (
                  <div className="rounded-xl overflow-hidden bg-slate-900 max-h-60 flex items-center justify-center">
                    {isVideo ? (
                      <video src={filePreview} controls className="w-full max-h-56 object-contain" />
                    ) : (
                      <img src={filePreview} alt="LinkedIn Media" className="w-full max-h-56 object-cover" />
                    )}
                  </div>
                )}

                <div className="flex items-center justify-around pt-2 border-t border-slate-100 text-slate-600 text-[11px] font-bold">
                  <button className="hover:text-blue-700">👍 Like</button>
                  <button className="hover:text-blue-700">💬 Comment</button>
                  <button className="hover:text-blue-700">🔄 Repost</button>
                  <button className="hover:text-blue-700">📤 Send</button>
                </div>
              </div>
            )}

            {/* TWITTER / X PREVIEW */}
            {previewTab === "twitter" && (() => {
              const rawCombined = `${title ? title + "\n\n" : ""}${description || ""}`;
              const sanitizedTweet = sanitizeForStandardTweetTier(rawCombined, title);
              const hasExternalLink = /(https?:\/\/|www\.)/i.test(rawCombined);

              return (
                <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs space-y-2.5">
                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-[11px]">
                    <div className="flex items-center gap-1.5 font-medium">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                      <span>X Cost Optimizer: <strong>$0.015 Standard Tier (~₹1.25)</strong></span>
                    </div>
                    <span className="text-[10px] bg-emerald-200/60 text-emerald-900 font-semibold px-1.5 py-0.5 rounded">
                      URLs Auto-Protected
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-slate-900 text-white font-bold text-xs flex items-center justify-center shrink-0">
                      {user?.name ? user.name.slice(0, 2).toUpperCase() : "X"}
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">{user?.name || "Creator"}</h4>
                      <p className="text-[10px] text-slate-400">@{user?.name ? user.name.toLowerCase().replace(/\s+/g, '') : "creator"} • Just Now</p>
                    </div>
                  </div>

                  <div className="text-xs text-slate-900 leading-relaxed whitespace-pre-wrap">
                    {sanitizedTweet ? renderFormattedHashtags(sanitizedTweet, "text-sky-500 font-semibold hover:underline cursor-pointer") : <span className="text-slate-400 italic">Tweet body text will render here...</span>}
                  </div>

                  {hasExternalLink && (
                    <div className="text-[10px] text-amber-800 bg-amber-50 p-2 rounded-lg border border-amber-200/80 flex items-start gap-1.5">
                      <span className="shrink-0 text-amber-600">🛡️</span>
                      <span><strong>$0.015 Guarantee Active:</strong> External web link removed from X payload to avoid Twitter&apos;s $0.20 surcharge ($0.185 saved). Facebook, Instagram & LinkedIn keep full links.</span>
                    </div>
                  )}

                  {filePreview && (
                    <div className="rounded-xl overflow-hidden bg-slate-950 max-h-56 flex items-center justify-center">
                      {isVideo ? (
                        <video src={filePreview} controls className="w-full max-h-52 object-contain" />
                      ) : (
                        <img src={filePreview} alt="Tweet Media" className="w-full max-h-52 object-cover" />
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* PINTEREST PREVIEW */}
            {previewTab === "pinterest" && (
              <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs text-center space-y-3">
                <div className="rounded-xl overflow-hidden bg-slate-900 aspect-[9/16] max-h-80 mx-auto flex items-center justify-center relative">
                  {filePreview ? (
                    isVideo ? (
                      <video src={filePreview} controls className="w-full h-full object-cover" />
                    ) : (
                      <img src={filePreview} alt="Vertical Asset" className="w-full h-full object-cover" />
                    )
                  ) : (
                    <div className="text-slate-400 space-y-2 p-4">
                      <PlatformIcon platform={previewTab} className="w-10 h-10 mx-auto text-indigo-500" />
                      <p className="text-xs font-medium text-slate-300">Upload 9:16 vertical video or photo for {previewTab}</p>
                    </div>
                  )}
                </div>
                <h4 className="text-xs font-bold text-slate-900 truncate">{title || "Post Title"}</h4>
              </div>
            )}

          </div>

        </div>

        {/* COLUMN 3: TARGET CHANNELS & PUBLISH */}
        <div className="lg:col-span-12 2xl:col-span-3 min-w-0 rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-2xs space-y-5">
          
          <div className="flex items-center justify-between border-b border-[#E9EAF3] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#17172E]">3. Target Channels</h2>
              <span className="text-[11px] font-semibold text-slate-500">
                {selectedIds.length} of {accounts.length} Selected
              </span>
            </div>

            {accounts.length > 0 && (
              <button
                type="button"
                onClick={handleToggleSelectAll}
                className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                  selectedIds.length === accounts.length
                    ? "bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100"
                    : "bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100"
                }`}
              >
                {selectedIds.length === accounts.length ? (
                  <>
                    <X className="w-3.5 h-3.5 text-rose-600 stroke-[2.5]" />
                    <span>Deselect All</span>
                  </>
                ) : (
                  <>
                    <CheckCheck className="w-3.5 h-3.5 text-indigo-600 stroke-[2.5]" />
                    <span>Select All ({accounts.length})</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Quick Filter Selection Pills */}
          {accounts.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
              <button
                type="button"
                onClick={handleToggleSelectAll}
                className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition-all cursor-pointer ${
                  selectedIds.length === accounts.length
                    ? "bg-indigo-600 text-white border-indigo-600 shadow-2xs"
                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                All ({accounts.length})
              </button>
              {accounts.some(a => a.platform === "facebook" || a.platform === "instagram") && (
                <button
                  type="button"
                  onClick={() => handleSelectGroup("meta")}
                  className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-all cursor-pointer"
                >
                  Meta (FB & IG)
                </button>
              )}
              {accounts.some(a => a.platform === "youtube") && (
                <button
                  type="button"
                  onClick={() => handleSelectGroup("video")}
                  className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 transition-all cursor-pointer"
                >
                  Video
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-slate-50 text-slate-500 border border-slate-200 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-all cursor-pointer ml-auto"
              >
                Clear
              </button>
            </div>
          )}

          {/* Account List Checkboxes */}
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
            {accounts.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium space-y-2 text-center">
                <p>No connected channels found.</p>
                <Link
                  href="/accounts"
                  className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-700 underline"
                >
                  + Connect Social Channels
                </Link>
              </div>
            ) : (
              accounts.map((acc) => {
                const isSelected = selectedIds.includes(acc._id);
                return (
                  <div
                    key={acc._id}
                    onClick={() => toggleSelect(acc._id)}
                    className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                      isSelected
                        ? "bg-indigo-50/80 border-indigo-500 shadow-2xs"
                        : "bg-slate-50/70 border-slate-200/80 hover:bg-slate-100"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlatformIcon platform={acc.platform} className="w-5 h-5 shrink-0" />
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-slate-900 truncate">
                          {acc.name || acc.accountName}
                        </h4>
                        <p className="text-[10.5px] text-slate-500 capitalize truncate">
                          {acc.platform}
                        </p>
                      </div>
                    </div>

                    <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                      isSelected ? "bg-indigo-600 border-indigo-600 text-white" : "border-slate-300 bg-white"
                    }`}>
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* PLATFORM-SPECIFIC VIDEO & POST SETTINGS */}
          {(hasYouTubeSelected || hasInstagramSelected || hasFacebookSelected) && (
            <div className="space-y-3 pt-3.5 border-t border-slate-100 animate-in fade-in duration-200">
              <div 
                onClick={() => setShowChannelOptimization(prev => !prev)}
                className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 hover:bg-slate-100 transition-all cursor-pointer select-none"
              >
                <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5 cursor-pointer">
                  <Sliders className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Channel Optimization & Formats</span>
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                    {showChannelOptimization ? "Expanded" : "Default Auto"}
                  </span>
                  {showChannelOptimization ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </div>
              </div>

              {showChannelOptimization && (
                <div className="space-y-3 pt-1 animate-in fade-in duration-200">
                  {/* YOUTUBE SETTINGS */}
                  {hasYouTubeSelected && (
                    <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-3 text-xs">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2 font-bold text-slate-900">
                          <div className="w-6 h-6 rounded-lg bg-red-50 text-red-600 flex items-center justify-center">
                            <PlatformIcon platform="youtube" className="w-3.5 h-3.5 text-red-600" />
                          </div>
                          <span>YouTube Video Controls</span>
                        </div>
                        <span className="text-[10px] font-bold text-red-700 bg-red-50 px-2 py-0.5 rounded-md border border-red-200/60">
                          YouTube v3
                        </span>
                      </div>

                      {/* YouTube Shorts vs Long Video Selector */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-slate-800">Format & Placement</span>
                          <span className="text-[10px] text-slate-400">Shorts (&le; 60s 9:16)</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100/80 border border-slate-200/60">
                          {[
                            { id: "auto", label: "Auto-Detect" },
                            { id: "shorts", label: "Shorts (#Shorts)" },
                            { id: "standard", label: "Long Video" }
                          ].map(fmt => (
                            <button
                              key={fmt.id}
                              type="button"
                              onClick={() => setYoutubeFormat(fmt.id)}
                              className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold text-center transition-all cursor-pointer ${
                                youtubeFormat === fmt.id
                                  ? "bg-red-600 text-white shadow-xs"
                                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                              }`}
                            >
                              {fmt.label}
                            </button>
                          ))}
                        </div>
                        {videoDimensions && (
                          <p className="text-[10.5px] text-slate-600 bg-slate-50 p-2 rounded-xl border border-slate-200/80 leading-snug flex items-center gap-1.5">
                            <span className="shrink-0">{videoDimensions.isVertical ? "📱" : "🎬"}</span>
                            <span>{videoDimensions.isVertical 
                              ? "Vertical (9:16) video detected — YouTube will automatically place it into the Shorts shelf!"
                              : "Horizontal (16:9) video detected — YouTube will publish it as Standard Long-form Video."}</span>
                          </p>
                        )}
                      </div>

                      {/* COPPA Made for Kids */}
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-slate-800">Made for Kids (COPPA)</span>
                          <span className="text-[9.5px] text-slate-400">Required</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100/80 border border-slate-200/60">
                          <button
                            type="button"
                            onClick={() => setYoutubeMadeForKids(false)}
                            className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold text-center transition-all cursor-pointer ${
                              !youtubeMadeForKids
                                ? "bg-indigo-600 text-white shadow-xs"
                                : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                            }`}
                          >
                            No (Recommended)
                          </button>
                          <button
                            type="button"
                            onClick={() => setYoutubeMadeForKids(true)}
                            className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold text-center transition-all cursor-pointer ${
                              youtubeMadeForKids
                                ? "bg-indigo-600 text-white shadow-xs"
                                : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                            }`}
                          >
                            Yes, for kids
                          </button>
                        </div>
                      </div>

                      {/* Category Dropdown */}
                      <div className="space-y-1 pt-1">
                        <span className="text-[11px] font-bold text-slate-800">Category</span>
                        <select
                          value={youtubeCategory}
                          onChange={e => setYoutubeCategory(e.target.value)}
                          className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none focus:border-red-500 focus:bg-white transition-all shadow-2xs"
                        >
                          <option value="22">People & Blogs (Default)</option>
                          <option value="24">Entertainment</option>
                          <option value="27">Education</option>
                          <option value="28">Science & Technology</option>
                          <option value="26">Howto & Style</option>
                          <option value="20">Gaming</option>
                          <option value="1">Film & Animation</option>
                          <option value="10">Music</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {/* INSTAGRAM SETTINGS */}
                  {hasInstagramSelected && (
                    <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-3 text-xs">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2 font-bold text-slate-900">
                          <div className="w-6 h-6 rounded-lg bg-pink-50 text-pink-600 flex items-center justify-center">
                            <PlatformIcon platform="instagram" className="w-3.5 h-3.5 text-pink-600" />
                          </div>
                          <span>Instagram Placement</span>
                        </div>
                        <span className="text-[10px] font-bold text-pink-700 bg-pink-50 px-2 py-0.5 rounded-md border border-pink-200/60">
                          Meta Graph
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold text-slate-800">Media Format</span>
                        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100/80 border border-slate-200/60">
                          {[
                            { id: "reels", label: "Reels (9:16)" },
                            { id: "feed", label: "Feed Post" },
                            { id: "stories", label: "Stories" }
                          ].map(opt => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setInstagramPlacement(opt.id)}
                              className={`py-1.5 px-1 rounded-lg text-[10.5px] font-bold text-center transition-all cursor-pointer ${
                                instagramPlacement === opt.id
                                  ? "bg-gradient-to-r from-amber-500 via-rose-500 to-purple-600 text-white shadow-xs"
                                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {instagramPlacement === "reels" && (
                        <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200/60">
                          <div>
                            <p className="text-[11px] font-bold text-slate-800">Share Reels to Main Feed</p>
                            <p className="text-[10px] text-slate-500">Also displays on profile grid</p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={instagramShareToFeed}
                            onClick={() => setInstagramShareToFeed(prev => !prev)}
                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                              instagramShareToFeed ? "bg-rose-600" : "bg-slate-300"
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                instagramShareToFeed ? "translate-x-4" : "translate-x-0"
                              }`}
                            />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* FACEBOOK SETTINGS */}
                  {hasFacebookSelected && (
                    <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-3 text-xs">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2 font-bold text-slate-900">
                          <div className="w-6 h-6 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                            <PlatformIcon platform="facebook" className="w-3.5 h-3.5 text-blue-600" />
                          </div>
                          <span>Facebook Placement</span>
                        </div>
                        <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200/60">
                          Meta Pages
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold text-slate-800">Placement Mode</span>
                        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100/80 border border-slate-200/60">
                          {[
                            { id: "reels_video", label: "Reels / Video Post" },
                            { id: "feed", label: "Page Feed Post" }
                          ].map(opt => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setFacebookPlacement(opt.id)}
                              className={`py-1.5 px-1 rounded-lg text-[10.5px] font-bold text-center transition-all cursor-pointer ${
                                facebookPlacement === opt.id
                                  ? "bg-blue-600 text-white shadow-xs"
                                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Publishing Mode Radio Tabs */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="text-xs font-bold text-slate-900">PUBLISHING MODE</label>
            <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200/80 text-xs font-bold">
              {[
                { id: "now", label: "Publish Now" },
                { id: "schedule", label: "Schedule" },
                { id: "draft", label: "Save / Draft" }
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPublishMode(m.id)}
                  className={`flex-1 min-w-[78px] py-2 px-2 rounded-lg transition-all text-center cursor-pointer whitespace-nowrap text-[11px] ${
                    publishMode === m.id
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Schedule Date & Time Pickers */}
          {publishMode === "schedule" && (
            <div className="space-y-3 p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200/80 animate-in fade-in duration-200">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-indigo-950">Schedule Date</label>
                <input
                  type="date"
                  value={scheduleDate}
                  onChange={e => setScheduleDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:border-indigo-600 shadow-2xs"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-indigo-950">Schedule Time</label>
                  <span className="text-[10px] font-bold text-indigo-600 bg-white px-1.5 py-0.5 rounded border border-indigo-200">
                    Peak: 6:30 PM
                  </span>
                </div>
                <input
                  type="time"
                  value={scheduleTime}
                  onChange={e => setScheduleTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:border-indigo-600 shadow-2xs"
                />
              </div>
            </div>
          )}

          {/* Comment Moderation Control */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/90 space-y-1.5 transition-all">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${disableComments ? 'bg-rose-100 text-rose-700' : 'bg-slate-200/80 text-slate-600'}`}>
                  <MessageSquareOff className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900">Disable Comments</h4>
                  <p className="text-[10px] text-slate-500 font-medium">Turn off public comments & replies</p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={disableComments}
                onClick={() => setDisableComments(prev => !prev)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  disableComments ? "bg-rose-600" : "bg-slate-300"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                    disableComments ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
            {disableComments && (
              <div className="pt-1 border-t border-slate-200/60 flex items-center justify-between text-[10px] text-rose-600 font-semibold">
                <span>Comments disabled on Instagram & X</span>
                <span className="text-[9px] bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">Active</span>
              </div>
            )}
          </div>

          {/* Primary Action Button */}
          <div className="pt-1 space-y-2.5">
            <button
              type="button"
              onClick={() => handlePost()}
              disabled={posting || uploadingMedia || (publishMode !== "draft" && selectedIds.length === 0)}
              className={`w-full py-3.5 px-4 rounded-xl text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-50 ${
                publishMode === "draft"
                  ? "bg-amber-500 hover:bg-amber-600 active:bg-amber-700 shadow-amber-500/25"
                  : "bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 shadow-indigo-600/25"
              }`}
            >
              {uploadingMedia ? (
                <RefreshCw className="w-4 h-4 animate-spin text-white" />
              ) : posting ? (
                <RefreshCw className="w-4 h-4 animate-spin text-white" />
              ) : publishMode === "draft" ? (
                <Bookmark className="w-4 h-4 fill-white" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {uploadingMedia
                  ? "⚡ Uploading Media to ImageKit CDN..."
                  : posting 
                  ? "Processing..." 
                  : editingPost
                  ? (publishMode === "draft" ? "Update Draft" : "Update & Publish Now")
                  : publishMode === "schedule" 
                  ? `Schedule Post for ${selectedIds.length} Channel(s)` 
                  : publishMode === "draft"
                  ? "Save as Draft"
                  : `Publish to ${selectedIds.length} Channel(s) Now`}
              </span>
            </button>

            {/* Quick Save as Draft Button with Solid Rich Amber BG Color */}
            {publishMode !== "draft" && (
              <button
                type="button"
                onClick={() => handlePost("draft")}
                disabled={posting || uploadingMedia}
                className="w-full py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white font-black text-xs shadow-md shadow-amber-500/25 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-[0.98]"
              >
                <Bookmark className="w-4 h-4 fill-white text-white" />
                <span>
                  {uploadingMedia ? "Uploading..." : editingPost ? "Update Saved Draft" : "Save as Draft (Don't Publish)"}
                </span>
              </button>
            )}
          </div>

          {/* Results Modal / Notification */}
          {results && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <h5 className="font-bold text-slate-900">Publish Confirmation</h5>
              {Object.entries(results).map(([accountId, r]) => {
                const acc = accounts.find(a => a._id === accountId) || {};
                return (
                  <div key={accountId} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-800">{acc.name || accountId}</span>
                      <span className={r.success ? "text-emerald-600 font-bold" : r.status === "pending" ? "text-amber-700 font-bold" : "text-rose-600 font-bold"}>
                        {r.success ? "Published" : r.status === "pending" ? "Awaiting confirmation" : "Error"}
                      </span>
                    </div>
                    {!r.success && r.error && (
                      <p className="text-[10px] text-rose-600 font-medium break-words leading-tight bg-rose-50/90 p-1.5 rounded-lg border border-rose-200">
                        {r.error}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

        </div>

      </div>

      {/* RECENT POSTS & DRAFTS LIST SECTION WITH VIDEO PREVIEW & ADVANCED EDIT BUTTON */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm lg:text-base font-bold text-slate-950">
              Recent Posts & Saved Drafts ({recentPosts.length})
            </h3>
            <p className="text-xs text-slate-500 font-normal">
              Posts and drafts saved from this composer. Click any video/media thumbnail to watch or click "Edit" to modify content.
            </p>
          </div>

          <Link
            href="/posts"
            className="text-xs font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 no-underline"
          >
            <span>View Full Library</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {loadingPosts ? (
          <div className="space-y-2 py-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse"></div>
            ))}
          </div>
        ) : recentPosts.length === 0 ? (
          <div className="text-center py-8 text-slate-400">
            <p className="text-xs font-medium">No posts or drafts created yet. Compose your first post above!</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-500 font-bold uppercase tracking-wider text-[10.5px]">
                  <th className="py-2.5 px-4">Content & Media</th>
                  <th className="py-2.5 px-3">Date / Time</th>
                  <th className="py-2.5 px-3">Channels</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {recentPosts.slice(0, 8).map(post => {
                  const isDraft = post.status === "Draft";
                  const isScheduled = post.status === "Scheduled";
                  const dateObj = post.scheduledAt ? new Date(post.scheduledAt) : new Date(post.createdAt);
                  const formattedDate = dateObj.toLocaleDateString(undefined, { month: "short", day: "numeric" });
                  const formattedTime = dateObj.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                  const isVideoMedia = post.mediaType === "video" || (post.mediaUrl && (post.mediaUrl.startsWith("data:video") || post.mediaUrl.match(/\.(mp4|mov|webm|avi|m4v)$/i)));

                  return (
                    <tr key={post._id || post.id} className="hover:bg-slate-50/60 transition-colors">
                      
                      {/* Content Column with Video/Photo Preview Thumbnail */}
                      <td className="py-3 px-4 max-w-sm">
                        <div className="flex items-center gap-3">
                          {post.mediaUrl ? (
                            <div 
                              onClick={() => setPreviewMedia({ url: post.mediaUrl, type: isVideoMedia ? "video" : "image", title: post.title, description: post.description })}
                              className="relative w-11 h-11 rounded-xl bg-slate-900 overflow-hidden shrink-0 group/media cursor-pointer border border-slate-200 shadow-2xs hover:scale-105 transition-transform"
                              title="Click to view full draft video/photo"
                            >
                              {isVideoMedia ? (
                                <>
                                  <video 
                                    key={"draft-" + post.mediaUrl}
                                    src={formatImageKitUrl(post.mediaUrl, true)} 
                                    playsInline
                                    preload="metadata"
                                    crossOrigin="anonymous"
                                    className="w-full h-full object-cover opacity-80" 
                                  />
                                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center group-hover/media:bg-black/20 transition-colors">
                                    <div className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                                      <Play className="w-3 h-3 fill-white ml-0.5" />
                                    </div>
                                  </div>
                                </>
                              ) : (
                                <img src={post.mediaUrl} alt={post.title} className="w-full h-full object-cover" />
                              )}
                            </div>
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200/80 text-slate-500 flex items-center justify-center shrink-0">
                              <FileText className="w-5 h-5" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-slate-900 text-xs block truncate">{post.title || "Untitled Post"}</span>
                            {post.description && (
                              <span className="text-slate-500 text-[11px] block truncate">{post.description}</span>
                            )}
                            {post.mediaUrl && (
                              <button
                                type="button"
                                onClick={() => setPreviewMedia({ url: post.mediaUrl, type: isVideoMedia ? "video" : "image", title: post.title, description: post.description })}
                                className="inline-flex items-center gap-1 text-[10.5px] font-bold text-indigo-600 hover:text-indigo-700 mt-0.5 cursor-pointer"
                              >
                                <Play className="w-3 h-3 fill-indigo-600" />
                                <span>Watch Draft Video</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Date / Time */}
                      <td className="py-3 px-3 text-slate-500 whitespace-nowrap">
                        {formattedDate} • {formattedTime}
                      </td>

                      {/* Channels */}
                      <td className="py-3 px-3 max-w-[240px]">
                        {post.channelDetails && post.channelDetails.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {post.channelDetails.slice(0, 2).map((ch, i) => (
                              <span
                                key={i}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10.5px] font-semibold text-slate-800"
                              >
                                <PlatformIcon platform={ch.platform} className="w-3 h-3 shrink-0" />
                                <span className="max-w-[80px] truncate">{ch.name}</span>
                              </span>
                            ))}
                            {post.channelDetails.length > 2 && (
                              <div className="relative group/ch">
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-extrabold text-[10px] cursor-pointer hover:bg-indigo-100 shadow-2xs transition-all">
                                  +{post.channelDetails.length - 2} channels
                                </span>
                                {/* Hover Popover List */}
                                <div className="absolute left-0 bottom-full mb-1.5 hidden group-hover/ch:flex flex-col gap-1.5 p-2.5 bg-slate-900 text-white rounded-xl shadow-xl z-30 min-w-[170px] max-w-[220px] text-[11px] border border-slate-700 animate-in fade-in duration-150">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-800 pb-1">
                                    Target Channels ({post.channelDetails.length})
                                  </span>
                                  <div className="max-h-36 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
                                    {post.channelDetails.map((ch, idx) => (
                                      <div key={idx} className="flex items-center gap-1.5 truncate text-slate-200 py-0.5">
                                        <PlatformIcon platform={ch.platform} className="w-3 h-3 shrink-0" />
                                        <span className="truncate">{ch.name}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px] italic">Channels linked</span>
                        )}
                      </td>

                      {/* Status Pill */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {isDraft ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10.5px] border border-amber-300">
                            Draft
                          </span>
                        ) : isScheduled ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold text-[10.5px] border border-blue-200">
                            <Calendar className="w-3 h-3" /> Scheduled
                          </span>
                        ) : post.status && post.status !== "Published" ? (
                          <span title={post.dispatchError || undefined} className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">{post.status}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[10.5px] border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" /> Published
                          </span>
                        )}
                      </td>

                      {/* Actions Column: Edit, Publish Now, Delete */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* EDIT BUTTON */}
                          <button
                            onClick={() => handleStartEdit(post)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-bold text-xs transition-all cursor-pointer shadow-2xs"
                            title="Edit draft content in composer"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Edit</span>
                          </button>

                          {/* PUBLISH NOW BUTTON */}
                          {isDraft && (
                            <button
                              onClick={() => handlePublishDraft(post._id || post.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-2xs transition-all cursor-pointer"
                              title="Publish draft now"
                            >
                              <Send className="w-3 h-3" />
                              <span>Publish Now</span>
                            </button>
                          )}

                          {/* DELETE BUTTON */}
                          <button
                            onClick={() => handleDeletePost(post._id || post.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-all cursor-pointer"
                            title="Delete draft"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* PROCESSING POPUP MODAL (PUBLISHING / DRAFTING / SCHEDULING ONLY) */}
      {posting && (
        <div className="fixed inset-0 z-[99999] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 text-center space-y-5 shadow-2xl border border-slate-100 relative overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Top ambient glow light */}
            <div className={`absolute -top-12 left-1/2 -translate-x-1/2 w-48 h-20 blur-2xl rounded-full pointer-events-none ${
              isPublishCancelled
                ? "bg-rose-500/25"
                : publishProgress.isFinished
                ? "bg-emerald-500/25"
                : processingAction === "draft"
                ? "bg-amber-500/25"
                : processingAction === "schedule"
                ? "bg-blue-500/25"
                : "bg-indigo-500/25"
            }`} />

            {/* Dynamic Animated Ring Icon */}
            <div className="relative mx-auto w-20 h-20 flex items-center justify-center">
              <div className={`absolute inset-0 rounded-full border-4 ${
                isPublishCancelled
                  ? "border-rose-100"
                  : publishProgress.isFinished
                  ? "border-emerald-100"
                  : processingAction === "draft"
                  ? "border-amber-100"
                  : processingAction === "schedule"
                  ? "border-blue-100"
                  : "border-indigo-100"
              }`} />
              <div className={`absolute inset-0 rounded-full border-4 border-t-transparent ${
                isPublishCancelled || publishProgress.isFinished ? "" : "animate-spin"
              } ${
                isPublishCancelled
                  ? "border-rose-500"
                  : publishProgress.isFinished
                  ? "border-emerald-500"
                  : processingAction === "draft"
                  ? "border-amber-500"
                  : processingAction === "schedule"
                  ? "border-blue-500"
                  : "border-indigo-600"
              }`} />
              <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center shadow-inner ${
                isPublishCancelled
                  ? "bg-rose-50 border-rose-100 text-rose-600"
                  : publishProgress.isFinished
                  ? "bg-emerald-50 border-emerald-100 text-emerald-600"
                  : processingAction === "draft"
                  ? "bg-amber-50 border-amber-100 text-amber-600"
                  : processingAction === "schedule"
                  ? "bg-blue-50 border-blue-100 text-blue-600"
                  : "bg-indigo-50 border-indigo-100 text-indigo-600"
              }`}>
                {isPublishCancelled ? (
                  <StopCircle className="w-6 h-6 text-rose-600" />
                ) : publishProgress.isFinished ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                ) : processingAction === "draft" ? (
                  <Bookmark className="w-6 h-6 fill-amber-500 text-amber-500 animate-pulse" />
                ) : processingAction === "schedule" ? (
                  <Calendar className="w-6 h-6 text-blue-600 animate-pulse" />
                ) : isVideo ? (
                  <FileVideo className="w-6 h-6 animate-pulse text-indigo-600" />
                ) : (
                  <Send className="w-5 h-5 animate-pulse text-indigo-600" />
                )}
              </div>
            </div>

            {/* Status Titles */}
            <div className="space-y-1.5">
              <h3 className="text-base font-black text-slate-900 tracking-tight">
                {isPublishCancelled
                  ? "🛑 Publishing Canceled by User"
                  : publishProgress.isFinished
                  ? "🎉 Multi-Channel Publishing Complete!"
                  : processingAction === "draft"
                  ? "📌 Saving Post as Draft..."
                  : processingAction === "schedule"
                  ? "📅 Scheduling Channels..."
                  : `🚀 Publishing to ${selectedIds.length} Channel(s)...`}
              </h3>
              
              {/* Step Counter: X of Y completed • Z remaining */}
              {processingAction === "publish" && publishProgress.total > 0 && (
                <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-50 py-1 px-3 rounded-lg border border-slate-200 w-fit mx-auto">
                  <span>Publishing:</span>
                  <span className="text-indigo-600">{publishProgress.completed} of {publishProgress.total} submitted</span>
                  <span className="text-slate-400">•</span>
                  <span className={publishProgress.remaining > 0 ? "text-amber-600" : "text-slate-500"}>
                    {publishProgress.remaining} remaining
                  </span>
                  {publishProgress.failed > 0 && (
                    <>
                      <span className="text-slate-400">•</span>
                      <span className="text-rose-600 font-bold">{publishProgress.failed} failed</span>
                    </>
                  )}
                </div>
              )}

              <p className="text-xs text-slate-500 font-medium leading-relaxed">
                {isPublishCancelled
                  ? "Process stopped. Channels published before cancellation remain active on social media."
                  : publishProgress.isFinished
                  ? "Social broadcast execution finished. You can review delivery status below."
                  : processingAction === "draft"
                  ? "Safely saving your creative content, caption, hashtags, and media into MongoDB draft storage."
                  : processingAction === "schedule"
                  ? `Queuing your post for automated multi-channel delivery on ${scheduleDate || "selected date"}.`
                  : "Broadcasting media payload sequentially across connected channels. You can cancel at any time."}
              </p>
            </div>

            {/* High-tech pulsing progress bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 px-1">
                <span>Overall Progress</span>
                <span className="text-indigo-600 font-black">
                  {publishProgress.total > 0
                    ? `${Math.round(((publishProgress.completed + publishProgress.failed) / publishProgress.total) * 100)}%`
                    : processingAction === "draft" || processingAction === "schedule"
                    ? "In Progress"
                    : "0%"}
                </span>
              </div>
              <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden relative shadow-inner">
                <div 
                  className={`h-full rounded-full transition-all duration-300 ${
                    isPublishCancelled
                      ? "bg-rose-500"
                      : publishProgress.isFinished
                      ? "bg-emerald-500"
                      : processingAction === "draft"
                      ? "bg-gradient-to-r from-amber-400 via-amber-500 to-amber-600"
                      : processingAction === "schedule"
                      ? "bg-gradient-to-r from-blue-400 via-indigo-500 to-blue-600"
                      : "bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-600"
                  }`} 
                  style={{
                    width: publishProgress.total > 0
                      ? `${Math.max(6, Math.min(100, Math.round(((publishProgress.completed + publishProgress.failed) / publishProgress.total) * 100)))}%`
                      : "100%"
                  }}
                />
              </div>
            </div>

            {/* Target Channels Live Status Badges */}
            {!uploadingMedia && processingAction === "publish" && selectedIds.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-[11px] font-bold text-slate-500 text-left px-1">
                  Channel Status:
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5 max-h-36 overflow-y-auto p-1 bg-slate-50/50 rounded-xl border border-slate-100">
                  {selectedIds.map(id => {
                    const acc = accounts.find(a => a._id === id);
                    if (!acc) return null;
                    const channelStatus = publishProgress.statusByAccount?.[id] || "pending";
                    return (
                      <span
                        key={id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold shadow-2xs transition-all ${
                          channelStatus === "success"
                            ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                            : channelStatus === "failed"
                            ? "bg-rose-50 border-rose-300 text-rose-800"
                            : channelStatus === "publishing"
                            ? "bg-indigo-50 border-indigo-400 text-indigo-800 animate-pulse ring-2 ring-indigo-200"
                            : channelStatus === "cancelled"
                            ? "bg-amber-50 border-amber-300 text-amber-800"
                            : "bg-white border-slate-200 text-slate-600"
                        }`}
                      >
                        <PlatformIcon platform={acc.platform} className="w-3.5 h-3.5 shrink-0" />
                        <span className="max-w-[100px] truncate">{acc.name || acc.platform}</span>
                        {channelStatus === "success" ? (
                          <span className="text-[10px] text-emerald-600">✅</span>
                        ) : channelStatus === "failed" ? (
                          <span className="text-[10px] text-rose-600">❌</span>
                        ) : channelStatus === "publishing" ? (
                          <RefreshCw className="w-3 h-3 text-indigo-600 animate-spin" />
                        ) : channelStatus === "cancelled" ? (
                          <span className="text-[10px] text-amber-600">⏹️</span>
                        ) : channelStatus === "awaiting" ? (
                          <span className="text-[10px] text-amber-700">Awaiting confirmation</span>
                        ) : (
                          <span className="text-[10px] text-slate-400">⏳</span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Action Buttons: Cancel Publishing vs Close Summary */}
            <div className="pt-2">
              {processingAction === "publish" && !publishProgress.isFinished && !isPublishCancelled ? (
                <button
                  type="button"
                  onClick={handleCancelPublish}
                  className="w-full py-2.5 px-4 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 active:scale-[0.99] text-rose-700 font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-xs cursor-pointer"
                >
                  <XCircle className="w-4 h-4 text-rose-600" />
                  <span>🛑 Cancel Publishing</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setPosting(false);
                    setPublishProgress(prev => ({ ...prev, isFinished: false }));
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-black active:scale-[0.99] text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Close & View Summary</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* FREE COPYRIGHT & FAIR USE MODAL */}
      {showCopyrightModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            
            {/* Header with High-Visibility Emerald Gradient */}
            <div className="px-6 py-4 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center border border-white/30 text-white shrink-0">
                  <ShieldCheck className="w-5 h-5 text-emerald-100" />
                </div>
                <div>
                  <h3 className="text-sm font-black tracking-tight flex items-center gap-1.5">
                    <span>✅ Free Copyright & Fair Use Notice</span>
                    <span className="text-[10px] bg-white/20 text-white px-2 py-0.5 rounded-full border border-white/30 font-bold">
                      Section 107
                    </span>
                  </h3>
                  <p className="text-[11px] text-emerald-100 font-medium">
                    Owner details edit karein aur 1-click description me add karein
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCopyrightModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center text-white transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
              
              {/* Tab Selector: Owner Info Form vs Full Custom Text */}
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-900">
                  {copyrightTab === "form" ? "Owner & Business Details (Auto-fill)" : "Custom Disclaimer Text Editor"}
                </span>
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setCopyrightTab("form")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      copyrightTab === "form"
                        ? "bg-white text-emerald-700 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Owner Form
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!customDisclaimerText) {
                        setCustomDisclaimerText(generateCopyrightText());
                      }
                      setCopyrightTab("custom");
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      copyrightTab === "custom"
                        ? "bg-white text-emerald-700 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Edit Full Text
                  </button>
                </div>
              </div>

              {copyrightTab === "form" ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Business Name */}
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700">Business / Brand Name</label>
                      <input
                        type="text"
                        value={ownerBusiness}
                        onChange={e => {
                          setOwnerBusiness(e.target.value);
                          setIsDisclaimerTextCustomized(false);
                        }}
                        placeholder="e.g. Kisan Groups"
                        className="w-full h-9 px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 shadow-2xs"
                      />
                    </div>

                    {/* WhatsApp Contact */}
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700">📞 WhatsApp Contact</label>
                      <input
                        type="text"
                        value={ownerWhatsapp}
                        onChange={e => {
                          setOwnerWhatsapp(e.target.value);
                          setIsDisclaimerTextCustomized(false);
                        }}
                        placeholder="e.g. 63900 59995"
                        className="w-full h-9 px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 shadow-2xs"
                      />
                    </div>

                    {/* Email */}
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700">📧 Official Email</label>
                      <input
                        type="email"
                        value={ownerEmail}
                        onChange={e => {
                          setOwnerEmail(e.target.value);
                          setIsDisclaimerTextCustomized(false);
                        }}
                        placeholder="e.g. info@kisangroups.in"
                        className="w-full h-9 px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 shadow-2xs"
                      />
                    </div>

                    {/* Website */}
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700">🌐 Website Link</label>
                      <input
                        type="text"
                        value={ownerWebsite}
                        onChange={e => {
                          setOwnerWebsite(e.target.value);
                          setIsDisclaimerTextCustomized(false);
                        }}
                        placeholder="e.g. www.kisangroups.in"
                        className="w-full h-9 px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 shadow-2xs"
                      />
                    </div>
                  </div>

                  {/* Live Rendered Preview */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Live Preview (How it will be added):</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(generateCopyrightText());
                          toast.success("Copied disclaimer to clipboard!");
                        }}
                        className="text-[10.5px] font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" /> Copy
                      </button>
                    </div>
                    <pre className="p-3.5 rounded-2xl bg-slate-900 text-emerald-300 text-[11px] font-mono whitespace-pre-wrap leading-relaxed border border-slate-800 shadow-inner max-h-48 overflow-y-auto">
                      {generateCopyrightText()}
                    </pre>
                  </div>
                </>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500">
                      Full Text (Directly modify any sentence):
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomDisclaimerText(generateCopyrightText());
                        setIsDisclaimerTextCustomized(false);
                        toast.success("Reset to default template");
                      }}
                      className="text-[10.5px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Reset to Default
                    </button>
                  </div>
                  <textarea
                    rows={12}
                    value={customDisclaimerText || generateCopyrightText()}
                    onChange={e => {
                      setCustomDisclaimerText(e.target.value);
                      setIsDisclaimerTextCustomized(true);
                    }}
                    className="w-full p-3 rounded-2xl border border-slate-300 font-mono text-xs text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 shadow-2xs leading-relaxed"
                  />
                </div>
              )}

              {/* Informational Legal Note */}
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-[11px] text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  <strong>Safe & Compliant:</strong> Section 107 declaration helps prevent false copyright strikes on YouTube, Instagram, and Facebook while ensuring your business contact information is professionally presented in every post.
                </span>
              </div>
            </div>

            {/* Footer Action Buttons */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setOwnerBusiness("Kisan Groups");
                  setOwnerWhatsapp("63900 59995");
                  setOwnerEmail("info@kisangroups.in");
                  setOwnerWebsite("www.kisangroups.in");
                  setCustomDisclaimerText("");
                  setIsDisclaimerTextCustomized(false);
                  toast.success("Reset to Kisan Groups default!");
                }}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Reset Details
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCopyrightModal(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveOwnerInfoAndInsert("replace")}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-xs font-bold text-slate-800 transition-all cursor-pointer"
                  title="Replace existing description with this disclaimer"
                >
                  Replace Description
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveOwnerInfoAndInsert("append")}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black shadow-md hover:shadow-lg shadow-emerald-600/30 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>➕ Add to Description (Bottom)</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* AUDIO & MUSIC COPYRIGHT COMPLIANCE MODAL */}
      {showAudioGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            
            {/* Header */}
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-teal-400 shrink-0">
                  <Music className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-black tracking-tight">Audio & Music Rights Guide</h3>
                  <p className="text-[11px] text-slate-400">Copyright guidelines & 1-click clearance for social publishing</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAudioGuideModal(false)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-all cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
              
              {/* Option 1: Real Human Voice */}
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Mic className="w-4 h-4 text-emerald-600 shrink-0" />
                    <h4 className="text-xs font-black text-slate-900">1. Creator Spoken Voice (Original Audio)</h4>
                  </div>
                  <span className="text-[9.5px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">100% Safe</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  For talking head videos, monologues, podcasts, vlogs & commentary. Verbal human speech is 100% original creator audio with zero copyright muting risk.
                </p>
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={handleDeclareOriginalVoice}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-xs flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Insert Voice Clearance Notice</span>
                  </button>
                </div>
              </div>

              {/* Option 2: Commercial & Trending Music */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Music className="w-4 h-4 text-indigo-600 shrink-0" />
                    <h4 className="text-xs font-black text-slate-900">2. Trending & Commercial Songs Workflow</h4>
                  </div>
                  <span className="text-[9.5px] bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full font-bold">Reels & Shorts</span>
                </div>
                <div className="text-[11px] text-slate-600 space-y-1.5 leading-relaxed">
                  <p>• <strong>Instagram / FB Reels:</strong> Export video with spoken audio or muted music, then add the song inside Instagram/FB using the <strong>Audio Sticker</strong> (Meta pays label royalties, eliminating mute risk & boosting reach).</p>
                  <p>• <strong>YouTube Shorts:</strong> Select the song using the <strong>Add Sound</strong> picker in YouTube Shorts.</p>
                </div>
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      handleDeclareMetaAudio();
                      setShowAudioGuideModal(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-xs flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                  >
                    <Scale className="w-3.5 h-3.5" />
                    <span>Insert Fair Use Audio Notice</span>
                  </button>
                </div>
              </div>

              {/* Option 3: Royalty-Free & Meta Sound Collection */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0" />
                    <h4 className="text-xs font-black text-slate-900">3. Royalty-Free Music Libraries</h4>
                  </div>
                  <span className="text-[9.5px] bg-teal-100 text-teal-800 px-2 py-0.5 rounded-full font-bold">Monetization Ready</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Use pre-licensed music from <strong>Meta Sound Collection</strong> (10,000+ free studio tracks) or <strong>YouTube Audio Library</strong> for safe commercial monetization across all platforms.
                </p>
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={handleDeclareRoyaltyFreeMusic}
                    className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold shadow-xs flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Insert Royalty-Free Clearance</span>
                  </button>
                </div>
              </div>

            </div>

            {/* Footer */}
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
              <span>Notice is automatically attached to caption</span>
              <button
                type="button"
                onClick={() => setShowAudioGuideModal(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-[11px] font-bold text-slate-800 transition-all cursor-pointer"
              >
                Close
              </button>
            </div>

          </div>
        </div>
      )}

      {/* PLATFORM COPYRIGHT DISPUTE & APPEAL GENERATOR MODAL */}
      {showDisputeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            
            {/* Header */}
            <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-indigo-600/30 backdrop-blur-xs flex items-center justify-center border border-indigo-400/30 text-white shrink-0">
                  <Scale className="w-5 h-5 text-indigo-300" />
                </div>
                <div>
                  <h3 className="text-sm font-black tracking-tight flex items-center gap-1.5">
                    <span>Platform Dispute & Appeal Generator</span>
                    <span className="text-[10px] bg-indigo-500/20 text-indigo-200 px-2 py-0.5 rounded-full border border-indigo-400/30 font-bold">
                      Legal Shield
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-300 font-medium">
                    Automated Counter-Notice for YouTube Content ID & Meta Rights Manager
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDisputeModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Platform Selector Tabs */}
            <div className="flex border-b border-slate-200 bg-slate-50 px-6 pt-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setDisputePlatform("youtube");
                  setCustomDisputeText(generateYouTubeDisputeText());
                }}
                className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                  disputePlatform === "youtube"
                    ? "border-red-600 text-red-600 font-black"
                    : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                <Play className="w-3.5 h-3.5 text-red-600" />
                <span>YouTube Content ID Dispute</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDisputePlatform("meta");
                  setCustomDisputeText(generateMetaDisputeText());
                }}
                className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                  disputePlatform === "meta"
                    ? "border-blue-600 text-blue-600 font-black"
                    : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                <Volume2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Meta / Instagram Audio Appeal</span>
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
              <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-900 space-y-1">
                <p className="font-bold flex items-center gap-1.5 text-indigo-950">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  <span>How to use this dispute notice:</span>
                </p>
                <p className="text-[11.5px] leading-relaxed text-indigo-800">
                  {disputePlatform === "youtube" 
                    ? "Go to YouTube Studio > Content > Copyright > Dispute > Choose 'Fair Use' > Paste this statement in the explanation box."
                    : "Go to Instagram / Meta Business Suite > Notifications > Audio Claim > Appeal > Paste this statement to restore original audio."}
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-900">Formal Legal Statement (Ready to Copy)</label>
                  <button
                    type="button"
                    onClick={() => {
                      if (disputePlatform === "youtube") {
                        setCustomDisputeText(generateYouTubeDisputeText());
                      } else {
                        setCustomDisputeText(generateMetaDisputeText());
                      }
                      toast.success("Reset dispute text to standard legal template");
                    }}
                    className="text-[11px] font-bold text-slate-500 hover:text-indigo-600 cursor-pointer"
                  >
                    Reset Template
                  </button>
                </div>

                <textarea
                  rows={13}
                  value={customDisputeText}
                  onChange={e => setCustomDisputeText(e.target.value)}
                  className="w-full p-4 rounded-2xl border border-slate-300 bg-slate-950 text-indigo-200 font-mono text-xs leading-relaxed focus:outline-none focus:border-indigo-600 shadow-inner"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowDisputeModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-all cursor-pointer"
              >
                Close
              </button>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(customDisputeText);
                  toast.success("📋 Copied official dispute notice to clipboard!");
                }}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md hover:shadow-indigo-600/30 flex items-center gap-2 cursor-pointer transition-all active:scale-95"
              >
                <Copy className="w-4 h-4" />
                <span>Copy Official Dispute Notice</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* MEDIA PREVIEW MODAL */}
      <MediaPreviewModal
        isOpen={Boolean(previewMedia)}
        onClose={() => setPreviewMedia(null)}
        mediaUrl={previewMedia?.url}
        mediaType={previewMedia?.type}
        title={previewMedia?.title}
        description={previewMedia?.description}
      />

    </div>
  );
}
