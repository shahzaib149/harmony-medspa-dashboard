"use client";

import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  CircleHelp,
  Code2,
  Eye,
  Heading2,
  Heading3,
  ImagePlus,
  List,
  ListOrdered,
  Loader2,
  MessageSquareQuote,
  Plus,
  Save,
  SearchCheck,
  Send,
  Trash2,
  Type,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Toast } from "@/components/ui/Toast";
import {
  DEFAULT_BLOG_CATEGORIES,
  blogSiteUrl,
  buildBlogTechnicalSeo,
  prepareSeoSuggestions,
  validateBlog,
} from "@/lib/blogs/seo";
import {
  type BlogBlockType,
  type BlogContentBlock,
  type BlogInput,
  type BlogRecord,
  type BlogStatus,
} from "@/lib/blogs/types";
import BlogImage from "@/app/blogs/BlogImage";
import { useBlogLifecycle } from "@/app/blogs/useBlogLifecycle";
import e from "./editor.module.css";

type Props = {
  mode: "new" | "edit";
  recordId?: string;
  canEdit: boolean;
  canDelete?: boolean;
  siteUrl?: string;
};

const EMPTY_BLOG: BlogInput = {
  title: "",
  slug: "",
  status: "Draft",
  primaryKeyword: "",
  category: "",
  tags: [],
  excerpt: "",
  content: [
    { id: "intro", type: "paragraph", text: "" },
    {
      id: "faqs",
      type: "faq",
      items: [
        { id: "faq-1", question: "", answer: "" },
        { id: "faq-2", question: "", answer: "" },
        { id: "faq-3", question: "", answer: "" },
      ],
    },
  ],
  seoTitle: "",
  metaDescription: "",
  relatedServiceUrl: "",
  relatedArticleUrls: [],
  ctaLabel: "Book a consultation",
  ctaUrl: "",
};

const BLOCK_OPTIONS: Array<{ type: BlogBlockType; label: string; short: string; Icon: typeof Type }> = [
  { type: "paragraph", label: "Paragraph", short: "Text", Icon: Type },
  { type: "heading2", label: "Heading", short: "H2", Icon: Heading2 },
  { type: "heading3", label: "Subheading", short: "H3", Icon: Heading3 },
  { type: "bulleted-list", label: "Bullets", short: "List", Icon: List },
  { type: "numbered-list", label: "Numbered", short: "Steps", Icon: ListOrdered },
  { type: "quote", label: "Quote", short: "Quote", Icon: MessageSquareQuote },
  { type: "image", label: "Image", short: "Image", Icon: ImagePlus },
  { type: "faq", label: "Frequently asked questions", short: "FAQ", Icon: CircleHelp },
];

const ARTICLE_BLOCK_OPTIONS = BLOCK_OPTIONS.filter(({ type }) => type !== "faq");

const SECTIONS = [
  { id: "brief", label: "Brief" },
  { id: "article", label: "Article" },
  { id: "next-step", label: "Next step" },
  { id: "search", label: "Search & sharing" },
] as const;

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `block-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function makeBlock(type: BlogBlockType): BlogContentBlock {
  if (type === "image") return { id: newId(), type, url: "", alt: "", caption: "" };
  if (type === "faq") return {
    id: newId(),
    type,
    items: [{ id: newId(), question: "", answer: "" }],
  };
  return { id: newId(), type, text: "" };
}

function withFaqSection(content: BlogContentBlock[]): BlogContentBlock[] {
  if (content.some((block) => block.type === "faq")) return content;
  return [
    ...content,
    {
      id: newId(),
      type: "faq",
      items: [
        { id: newId(), question: "", answer: "" },
        { id: newId(), question: "", answer: "" },
        { id: newId(), question: "", answer: "" },
      ],
    },
  ];
}

function recordToInput(record: BlogRecord): BlogInput {
  return {
    title: record.title,
    slug: record.slug,
    status: record.status,
    primaryKeyword: record.primaryKeyword,
    category: record.category,
    tags: record.tags,
    excerpt: record.excerpt,
    content: withFaqSection(record.content.length ? record.content : [{ id: "intro", type: "paragraph", text: "" }]),
    seoTitle: record.seoTitle,
    metaDescription: record.metaDescription,
    relatedServiceUrl: record.relatedServiceUrl,
    relatedArticleUrls: record.relatedArticleUrls,
    ctaLabel: record.ctaLabel,
    ctaUrl: record.ctaUrl,
  };
}

function statusTone(status: BlogStatus) {
  if (status === "Published") return e.live;
  if (status === "In Review") return e.review;
  if (status === "Archived") return e.archived;
  return e.draft;
}

function Label({ children, optional, hint }: { children: React.ReactNode; optional?: boolean; hint?: React.ReactNode }) {
  return (
    <span className={e.label}>
      <span>{children}{optional && <em> optional</em>}</span>
      {hint ? <small>{hint}</small> : null}
    </span>
  );
}

/** Character count with a thin meter that turns amber past the limit. */
function Count({ value, max, min }: { value: number; max: number; min?: number }) {
  const over = value > max;
  const short = typeof min === "number" && value > 0 && value < min;
  return (
    <span className={e.count} data-over={over || undefined} data-short={short || undefined}>
      <i aria-hidden="true"><b style={{ width: `${Math.min(100, (value / max) * 100)}%` }} /></i>
      {value}/{max}
    </span>
  );
}

function SectionHead({ number, title, lead }: { number: string; title: string; lead: string }) {
  return (
    <header className={e.sectionHead}>
      <span className={e.sectionNumber}>{number}</span>
      <div>
        <h2>{title}</h2>
        <p>{lead}</p>
      </div>
    </header>
  );
}

/** Sticky step bar: shows how far the article is and jumps to each part. */
function StepBar({ steps, active, onSelect }: { steps: Array<{ id: string; label: string; done: boolean }>; active: string; onSelect: (id: string) => void }) {
  const done = steps.filter((step) => step.done).length;
  return (
    <nav className={e.steps} aria-label="Article sections">
      <span className={e.stepsTrack} aria-hidden="true"><i style={{ width: `${(done / steps.length) * 100}%` }} /></span>
      <ol>
        {steps.map((step, index) => (
          <li key={step.id}>
            <a href={`#${step.id}`} onClick={() => onSelect(step.id)} aria-current={active === step.id ? "location" : undefined} data-done={step.done || undefined}>
              <span className={e.stepMark} aria-hidden="true">{step.done ? <Check size={11} strokeWidth={3} /> : index + 1}</span>
              {step.label}
              <span className="sr-only">{step.done ? " (complete)" : " (not complete)"}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function ContentBlockEditor({
  block,
  index,
  total,
  disabled,
  onChange,
  onMove,
  onRemove,
}: {
  block: BlogContentBlock;
  index: number;
  total: number;
  disabled: boolean;
  onChange: (block: BlogContentBlock) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const option = BLOCK_OPTIONS.find((item) => item.type === block.type) || BLOCK_OPTIONS[0];

  function updateFaqItem(itemIndex: number, field: "question" | "answer", value: string) {
    if (block.type !== "faq") return;
    onChange({
      ...block,
      items: block.items.map((item, position) => position === itemIndex ? { ...item, [field]: value } : item),
    });
  }

  function moveFaqItem(itemIndex: number, direction: -1 | 1) {
    if (block.type !== "faq") return;
    const target = itemIndex + direction;
    if (target < 0 || target >= block.items.length) return;
    const items = [...block.items];
    [items[itemIndex], items[target]] = [items[target], items[itemIndex]];
    onChange({ ...block, items });
  }

  function removeFaqItem(itemIndex: number) {
    if (block.type !== "faq") return;
    const items = block.items.filter((_, position) => position !== itemIndex);
    onChange({
      ...block,
      items: items.length ? items : [{ id: newId(), question: "", answer: "" }],
    });
  }

  if (block.type === "faq") {
    const complete = block.items.filter((item) => item.question.trim() && item.answer.trim()).length;
    return (
      <section className={e.faq} aria-label="Frequently asked questions">
        <header className={e.faqHead}>
          <div>
            <h3>Questions patients ask</h3>
            <p>Short, direct answers. Three to six questions works well for readers and answer engines.</p>
          </div>
          <span className={e.faqCount} data-good={complete >= 3 || undefined}>{complete} of {block.items.length} answered</span>
        </header>
        <ol className={e.faqList}>
          {block.items.map((item, itemIndex) => (
            <li key={item.id} className={e.faqItem}>
              <span className={e.faqNumber} aria-hidden="true">Q{itemIndex + 1}</span>
              <div className={e.faqFields}>
                <label>
                  <span className="sr-only">Question {itemIndex + 1}</span>
                  <input disabled={disabled} value={item.question} onChange={(event) => updateFaqItem(itemIndex, "question", event.target.value)} placeholder="How long should I avoid exercise after Botox?" className={e.faqQuestion} />
                </label>
                <label>
                  <span className="sr-only">Answer {itemIndex + 1}</span>
                  <textarea disabled={disabled} value={item.answer} onChange={(event) => updateFaqItem(itemIndex, "answer", event.target.value)} rows={2} placeholder="Write a direct, useful answer..." className={e.faqAnswer} />
                </label>
              </div>
              {!disabled && (
                <div className={e.tools}>
                  <button type="button" onClick={() => moveFaqItem(itemIndex, -1)} disabled={itemIndex === 0} aria-label={`Move FAQ question ${itemIndex + 1} up`}><ArrowUp size={14} /></button>
                  <button type="button" onClick={() => moveFaqItem(itemIndex, 1)} disabled={itemIndex === block.items.length - 1} aria-label={`Move FAQ question ${itemIndex + 1} down`}><ArrowDown size={14} /></button>
                  <button type="button" onClick={() => removeFaqItem(itemIndex)} aria-label={`Remove FAQ question ${itemIndex + 1}`} data-danger><Trash2 size={14} /></button>
                </div>
              )}
            </li>
          ))}
        </ol>
        {!disabled && (
          <button
            type="button"
            className={e.textButton}
            disabled={block.items.length >= 12}
            onClick={() => onChange({ ...block, items: [...block.items, { id: newId(), question: "", answer: "" }] })}
          >
            <Plus size={14} /> Add a question
          </button>
        )}
        <p className={e.fine}>FAQs stay visible in the article for readers and answer engines. No separate FAQ rich-result schema is created.</p>
      </section>
    );
  }

  return (
    <div className={e.block} data-type={block.type}>
      <span className={e.gutter} aria-hidden="true">{option.short}</span>
      <div className={e.blockBody}>
        {block.type === "image" ? (
          <div className={e.imageBlock}>
            <div className={e.imageFrame}>
              {block.url ? <BlogImage url={block.url} alt={block.alt || "Article image preview"} /> : <span><ImagePlus size={22} /><small>Paste an image link to preview it</small></span>}
            </div>
            <div className={e.imageFields}>
              <label>
                <Label>Image link</Label>
                <input disabled={disabled} type="url" value={block.url} onChange={(event) => onChange({ ...block, url: event.target.value })} placeholder="https://..." className={e.input} />
              </label>
              <label>
                <Label>Alt text</Label>
                <input disabled={disabled} value={block.alt} onChange={(event) => onChange({ ...block, alt: event.target.value })} placeholder="Describe the image clearly" className={e.input} />
              </label>
              <label>
                <Label optional>Caption</Label>
                <input disabled={disabled} value={block.caption} onChange={(event) => onChange({ ...block, caption: event.target.value })} placeholder="Shown under the image" className={e.input} />
              </label>
              <p className={e.fine}>The first image is required to publish and must load in this preview.</p>
            </div>
          </div>
        ) : (
          <label className={e.writeLabel}>
            <span className="sr-only">{option.label} {index + 1}</span>
            <textarea
              disabled={disabled}
              value={block.text}
              onChange={(event) => onChange({ ...block, text: event.target.value })}
              rows={block.type === "paragraph" ? 4 : block.type.includes("list") ? 3 : 1}
              placeholder={block.type.includes("list") ? "One item per line" : block.type === "paragraph" ? "Write this part of the article..." : block.type === "quote" ? "A line worth pulling out" : `${option.label}`}
              className={e.write}
            />
          </label>
        )}
      </div>
      {!disabled && (
        <div className={e.tools}>
          <button type="button" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move section ${index + 1} up`}><ArrowUp size={14} /></button>
          <button type="button" onClick={() => onMove(1)} disabled={index === total - 1} aria-label={`Move section ${index + 1} down`}><ArrowDown size={14} /></button>
          <button type="button" onClick={onRemove} aria-label={`Remove section ${index + 1}`} data-danger><Trash2 size={14} /></button>
        </div>
      )}
    </div>
  );
}

export default function BlogEditor({ mode, recordId, canEdit, canDelete = false, siteUrl }: Props) {
  const router = useRouter();
  const [blog, setBlog] = useState<BlogInput>(EMPTY_BLOG);
  const [record, setRecord] = useState<BlogRecord | null>(null);
  const [original, setOriginal] = useState(JSON.stringify(EMPTY_BLOG));
  const [loading, setLoading] = useState(mode === "edit");
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [confirmAction, setConfirmAction] = useState<"publish" | null>(null);
  const [activeSection, setActiveSection] = useState<string>("brief");
  const [toast, setToast] = useState<{ variant: "success" | "danger" | "warning" | "info"; message: string } | null>(null);
  const lifecycle = useBlogLifecycle({
    onToast: setToast,
    onChanged: (next) => {
      const input = recordToInput(next);
      setRecord(next);
      setBlog(input);
      setOriginal(JSON.stringify(input));
      router.refresh();
    },
    onDeleted: () => router.replace("/blogs"),
  });
  const previousSuggestions = useRef({ slug: "", seoTitle: "", metaDescription: "" });
  const configuredSiteUrl = blogSiteUrl(siteUrl);
  const dirty = JSON.stringify(blog) !== original;
  const urlLocked = Boolean(record?.publishedAt);
  const archived = blog.status === "Archived";
  const lifecycleTarget = record ? { id: record.id, title: record.title, slug: record.slug, status: record.status } : null;
  const requestPublish = () => {
    const next = validateBlog({ ...blog, status: "Published" });
    if (next.errors.length) {
      setIssues(next.errors);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else setConfirmAction("publish");
  };

  const load = useCallback(async () => {
    if (mode !== "edit" || !recordId) return;
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch(`/api/airtable/blogs/${recordId}`, { cache: "no-store" });
      const body = await response.json() as {
        blog?: BlogRecord;
        error?: string;
      };
      if (!response.ok || !body.blog) throw new Error(body.error || "Blog article could not be loaded.");
      const input = recordToInput(body.blog);
      setRecord(body.blog);
      setBlog(input);
      setOriginal(JSON.stringify(input));
      previousSuggestions.current = {
        slug: input.slug,
        seoTitle: input.seoTitle,
        metaDescription: input.metaDescription,
      };
    } catch (event) {
      setLoadError(event instanceof Error ? event.message : "Blog article could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [mode, recordId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Highlight the step for the part of the article in view: the last part whose top has passed under the step bar.
  useEffect(() => {
    if (loading || loadError) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let current: string = SECTIONS[0].id;
      for (const section of SECTIONS) {
        const node = document.getElementById(section.id);
        if (node && node.getBoundingClientRect().top <= 160) current = section.id;
      }
      setActiveSection(atBottom ? SECTIONS[SECTIONS.length - 1].id : current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [loading, loadError]);

  const validation = useMemo(() => validateBlog(blog), [blog]);
  const publishCheck = useMemo(() => validateBlog({ ...blog, status: "Published" }), [blog]);
  const technicalSeo = useMemo(() => buildBlogTechnicalSeo({
    ...blog,
    publishedAt: record?.publishedAt || null,
    updatedAt: record?.updatedAt || "",
  }, configuredSiteUrl), [blog, configuredSiteUrl, record]);

  function patch<K extends keyof BlogInput>(key: K, value: BlogInput[K]) {
    setBlog((current) => ({ ...current, [key]: value }));
  }

  function prepareSeo(force = false) {
    if (!blog.primaryKeyword.trim()) {
      setToast({ variant: "warning", message: "Enter the primary keyword first." });
      return;
    }
    const next = prepareSeoSuggestions(blog.primaryKeyword);
    const previous = previousSuggestions.current;
    setBlog((current) => ({
      ...current,
      slug: urlLocked ? current.slug : force || !current.slug || current.slug === previous.slug ? next.slug : current.slug,
      seoTitle: force || !current.seoTitle || current.seoTitle === previous.seoTitle ? next.seoTitle : current.seoTitle,
      metaDescription: force || !current.metaDescription || current.metaDescription === previous.metaDescription ? next.metaDescription : current.metaDescription,
    }));
    previousSuggestions.current = next;
    setToast({ variant: "info", message: force ? "Technical SEO suggestions refreshed." : "Technical SEO prepared from the primary keyword." });
  }

  function updateBlock(index: number, next: BlogContentBlock) {
    patch("content", blog.content.map((block, position) => position === index ? next : block));
  }

  function moveBlock(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= blog.content.length) return;
    if (blog.content[index]?.type === "faq" || blog.content[target]?.type === "faq") return;
    const next = [...blog.content];
    [next[index], next[target]] = [next[target], next[index]];
    patch("content", next);
  }

  function removeBlock(index: number) {
    if (blog.content[index]?.type === "faq") return;
    const next = blog.content.filter((_, position) => position !== index);
    patch("content", next.some((block) => block.type !== "faq") ? next : [makeBlock("paragraph"), ...next]);
  }

  function addArticleBlock(type: BlogBlockType) {
    const faqIndex = blog.content.findIndex((block) => block.type === "faq");
    if (faqIndex === -1) {
      patch("content", [...blog.content, makeBlock(type)]);
      return;
    }
    patch("content", [
      ...blog.content.slice(0, faqIndex),
      makeBlock(type),
      ...blog.content.slice(faqIndex),
    ]);
  }

  async function save(status: BlogStatus) {
    const payload = { ...blog, status };
    if (status === "Published") {
      const result = validateBlog(payload);
      if (result.errors.length) {
        setIssues(result.errors);
        setConfirmAction(null);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
    } else if (!payload.title.trim() || !payload.slug.trim()) {
      setIssues([!payload.title.trim() ? "Add an article title before saving." : "Add a URL slug before saving."]);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setSaving(true);
    setIssues([]);
    try {
      const endpoint = mode === "edit" && recordId ? `/api/airtable/blogs/${recordId}` : "/api/airtable/blogs";
      const response = await fetch(endpoint, {
        method: mode === "edit" && recordId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json() as {
        blog?: BlogRecord;
        error?: string;
        publicationSync?: { ok: boolean; skipped?: boolean; message?: string };
      };
      if (!response.ok || !body.blog) throw new Error(body.error || "Blog article could not be saved.");
      const input = recordToInput(body.blog);
      setRecord(body.blog);
      setBlog(input);
      setOriginal(JSON.stringify(input));
      setConfirmAction(null);
      const publicSyncFailed = body.publicationSync && !body.publicationSync.ok;
      setToast(publicSyncFailed
        ? {
            variant: "warning",
            message: `${status === "Published" ? "Published in Airtable" : "Saved in Airtable"}, but the public website refresh is pending. ${body.publicationSync?.message || "Check the website publishing configuration."}`,
          }
        : {
            variant: "success",
            message: status === "Published"
              ? "Article published and the public website was refreshed."
              : status === "Archived" ? "Archived article saved. It stays hidden from the website." : status === "In Review" ? "Saved. The article stays in review and hidden from the website." : "Draft saved to Airtable.",
          });
      if (mode === "new") router.replace(`/blogs/${body.blog.id}`);
      router.refresh();
    } catch (event) {
      setConfirmAction(null);
      setToast({ variant: "danger", message: event instanceof Error ? event.message : "Blog article could not be saved." });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <LoadingRegion label="Loading article" className={e.page}>
        <Skeleton className="h-5 w-32 rounded-full" />
        <div className="mt-8 grid gap-3"><Skeleton className="h-3 w-40 rounded-full" /><Skeleton className="h-11 w-3/4 rounded-xl" /><Skeleton className="h-4 w-1/2 rounded-full" /></div>
        <Skeleton className="mt-8 h-10 w-full rounded-xl" />
        <div className={e.layout}>
          <div className="grid gap-4 pt-8"><Skeleton className="h-6 w-48 rounded-full" /><Skeleton className="h-12 w-full rounded-xl" /><Skeleton className="h-12 w-full rounded-xl" /><Skeleton className="h-64 w-full rounded-xl" /></div>
          <div className="grid content-start gap-3 pt-8"><Skeleton className="h-48 w-full rounded-2xl" /><Skeleton className="h-40 w-full rounded-2xl" /></div>
        </div>
      </LoadingRegion>
    );
  }

  if (loadError) {
    return (
      <div className={e.page}>
        <Link href="/blogs" className={e.back}><ArrowLeft size={15} aria-hidden="true" /> Blog library</Link>
        <div className={e.loadError} role="alert">
          <h2>This article could not be opened</h2>
          <p>{loadError}</p>
          <button type="button" onClick={() => void load()} className={e.ghost}>Try again</button>
        </div>
      </div>
    );
  }

  const tone = statusTone(blog.status);
  const steps = [
    { id: "brief", label: "Brief", done: Boolean(blog.primaryKeyword.trim() && blog.title.trim() && blog.excerpt.trim()) },
    { id: "article", label: "Article", done: validation.wordCount > 0 },
    { id: "next-step", label: "Next step", done: Boolean(blog.relatedServiceUrl.trim() && blog.ctaLabel.trim() && blog.ctaUrl.trim()) },
    { id: "search", label: "Search & sharing", done: Boolean(blog.seoTitle.trim() && blog.metaDescription.trim() && blog.slug.trim()) },
  ];
  const blockers = publishCheck.errors;
  const ready = blockers.length === 0;
  const searchHost = (() => {
    try { return new URL(technicalSeo.canonical).host.replace(/^www\./, ""); } catch { return "harmonymedspafl.com"; }
  })();
  const publishLabel = archived ? "Restore and publish" : "Publish";

  return (
    <div className={e.page}>
      {toast && <Toast variant={toast.variant} message={toast.message} onClose={() => setToast(null)} />}

      <div className={e.top}>
        <Link href="/blogs" className={e.back}><ArrowLeft size={15} aria-hidden="true" /> Blog library</Link>
        <div className={e.topActions}>
          {mode === "edit" && recordId && (
            <Link href={`/blogs/${recordId}`} className={e.ghost}><Eye size={15} aria-hidden="true" /> Preview</Link>
          )}
          {canEdit && (
            <>
              <button disabled={saving || !dirty} type="button" onClick={() => void save(blog.status)} className={e.ghost}>
                {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} {dirty ? "Save changes" : "Saved"}
              </button>
              {blog.status !== "Published" && (
                <button disabled={saving} type="button" onClick={requestPublish} className={e.primary}>
                  {archived ? <ArchiveRestore size={15} /> : <Send size={15} />} {publishLabel}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <header className={e.head}>
        <p className={e.eyebrow}>{mode === "new" ? "New article" : blog.category.trim() || "Editing article"}</p>
        <h1 className={e.title} data-empty={!blog.title.trim() || undefined}>{blog.title.trim() || "Untitled article"}</h1>
        <div className={e.statusline}>
          <span className={`${e.state} ${tone}`}><i aria-hidden="true" />{blog.status}</span>
          <span className={e.sep} aria-hidden="true" />
          <code>/blog/{blog.slug || "untitled"}</code>
          <span className={e.sep} aria-hidden="true" />
          <span>{validation.wordCount.toLocaleString()} words</span>
          <span className={e.sep} aria-hidden="true" />
          <span className={dirty ? e.unsaved : undefined}>{dirty ? "Unsaved changes" : "All changes saved"}</span>
        </div>
      </header>

      <StepBar steps={steps} active={activeSection} onSelect={setActiveSection} />

      {!canEdit && (
        <p className={e.notice}>You have read-only access. Editors and administrators can save and publish.</p>
      )}

      {issues.length > 0 && (
        <div role="alert" className={e.issues}>
          <AlertTriangle size={17} aria-hidden="true" />
          <div><b>Finish these first</b><ul>{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul></div>
        </div>
      )}

      <div className={e.layout}>
        <div className={e.main}>
          <section id="brief" className={e.section}>
            <SectionHead number="01" title="The brief" lead="The question this article answers, and how it reads in the library." />
            <div className={e.fields}>
              <label className={e.wide}>
                <Label hint="Fills the search fields below">Primary keyword</Label>
                <div className={e.keyword}>
                  <SearchCheck size={16} aria-hidden="true" />
                  <input disabled={!canEdit} value={blog.primaryKeyword} onChange={(event) => patch("primaryKeyword", event.target.value)} onBlur={() => prepareSeo(false)} placeholder="Botox aftercare" />
                  <button disabled={!canEdit || !blog.primaryKeyword.trim()} type="button" onClick={() => prepareSeo(true)}>Prepare SEO</button>
                </div>
              </label>
              <label className={e.wide}>
                <Label>Article title</Label>
                <textarea disabled={!canEdit} value={blog.title} onChange={(event) => patch("title", event.target.value.replace(/\n/g, " "))} rows={1} placeholder="The reader-facing title" className={e.titleField} />
              </label>
              <label>
                <Label>Category</Label>
                <input disabled={!canEdit} list="blog-categories" value={blog.category} onChange={(event) => patch("category", event.target.value)} placeholder="Choose or type a category" className={e.input} />
                <datalist id="blog-categories">{DEFAULT_BLOG_CATEGORIES.map((item) => <option key={item} value={item} />)}</datalist>
              </label>
              <label>
                <Label optional hint="Comma separated">Tags</Label>
                <input disabled={!canEdit} value={blog.tags.join(", ")} onChange={(event) => patch("tags", event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean))} placeholder="Botox, Aftercare, Sarasota" className={e.input} />
              </label>
              <label className={e.wide}>
                <Label hint={<Count value={blog.excerpt.length} max={600} />}>Excerpt</Label>
                <textarea disabled={!canEdit} value={blog.excerpt} onChange={(event) => patch("excerpt", event.target.value)} rows={3} maxLength={600} placeholder="A short summary for the blog library and link previews" className={e.textarea} />
              </label>
            </div>
          </section>

          <section id="article" className={e.section}>
            <SectionHead number="02" title="The article" lead="Written by hand, part by part. Hover a part to move or remove it." />
            <div className={e.manuscript}>
              {blog.content.map((block, index) => (
                <ContentBlockEditor key={block.id} block={block} index={index} total={blog.content.length} disabled={!canEdit} onChange={(next) => updateBlock(index, next)} onMove={(direction) => moveBlock(index, direction)} onRemove={() => removeBlock(index)} />
              ))}
            </div>
            {canEdit && (
              <div className={e.insert}>
                <span>Add</span>
                {ARTICLE_BLOCK_OPTIONS.map(({ type, label, Icon }) => (
                  <button key={type} type="button" onClick={() => addArticleBlock(type)}><Icon size={14} aria-hidden="true" /> {label}</button>
                ))}
              </div>
            )}
          </section>

          <section id="next-step" className={e.section}>
            <SectionHead number="03" title="The next step" lead="Where a reader goes after the answer: the matching Harmony service and one clear action." />
            <div className={e.fields}>
              <label className={e.wide}>
                <Label>Related service page</Label>
                <input disabled={!canEdit} type="url" value={blog.relatedServiceUrl} onChange={(event) => patch("relatedServiceUrl", event.target.value)} placeholder="https://www.harmonymedspafl.com/..." className={e.input} />
              </label>
              <label className={e.wide}>
                <Label optional hint="One link per line">Related articles</Label>
                <textarea disabled={!canEdit} value={blog.relatedArticleUrls.join("\n")} onChange={(event) => patch("relatedArticleUrls", event.target.value.split("\n").map((url) => url.trim()).filter(Boolean))} rows={2} placeholder="https://..." className={e.textarea} />
              </label>
              <label>
                <Label>Button text</Label>
                <input disabled={!canEdit} value={blog.ctaLabel} onChange={(event) => patch("ctaLabel", event.target.value)} placeholder="Book a consultation" className={e.input} />
              </label>
              <label>
                <Label>Button link</Label>
                <input disabled={!canEdit} type="url" value={blog.ctaUrl} onChange={(event) => patch("ctaUrl", event.target.value)} placeholder="https://..." className={e.input} />
              </label>
              <div className={`${e.wide} ${e.ctaPreview}`} aria-hidden="true">
                <span>How it ends</span>
                <b>{blog.ctaLabel.trim() || "Book a consultation"}</b>
              </div>
            </div>
          </section>

          <section id="search" className={e.section}>
            <SectionHead number="04" title="Search & sharing" lead="What people see on Google and in link previews. Prepared from the keyword; edit freely." />
            <div className={e.serp} aria-label="Search result preview">
              <span className={e.serpSite}><i aria-hidden="true">H</i><span><b>Harmony Med Spa</b><small>{searchHost} › blog › {blog.slug || "untitled"}</small></span></span>
              <p className={e.serpTitle}>{blog.seoTitle.trim() || blog.title.trim() || "SEO title"}</p>
              <p className={e.serpText}>{blog.metaDescription.trim() || "The meta description appears here, under the title."}</p>
            </div>
            <div className={e.fields}>
              <label className={e.wide}>
                <Label hint={<Count value={blog.seoTitle.length} max={60} min={30} />}>SEO title</Label>
                <input disabled={!canEdit} value={blog.seoTitle} onChange={(event) => patch("seoTitle", event.target.value)} className={e.input} />
              </label>
              <label className={e.wide}>
                <Label hint={<Count value={blog.metaDescription.length} max={160} min={120} />}>Meta description</Label>
                <textarea disabled={!canEdit} value={blog.metaDescription} onChange={(event) => patch("metaDescription", event.target.value)} rows={3} className={e.textarea} />
              </label>
              <label className={e.wide}>
                <Label hint={urlLocked ? "Locked after first publication" : undefined}>Web address</Label>
                <div className={e.slug} data-locked={urlLocked || undefined}>
                  <span>/blog/</span>
                  <input disabled={!canEdit || urlLocked} value={blog.slug} onChange={(event) => patch("slug", event.target.value)} />
                </div>
              </label>
            </div>
            <details className={e.auto}>
              <summary><span><Code2 size={15} aria-hidden="true" /> Added by the website automatically</span><ChevronDown size={15} aria-hidden="true" /></summary>
              <div className={e.autoBody}>
                <ul className={e.autoList}>
                  {["Canonical address", "Link preview (Open Graph)", "Article schema", "Breadcrumbs", blog.status === "Published" ? "Listed in the sitemap" : "Sitemap entry on publish"].map((item) => <li key={item}><Check size={13} aria-hidden="true" /> {item}</li>)}
                </ul>
                <dl className={e.autoFacts}>
                  <div><dt>Canonical</dt><dd>{technicalSeo.canonical}</dd></div>
                  <div><dt>Breadcrumbs</dt><dd>{technicalSeo.breadcrumbs.map((item) => item.name).join(" → ")}</dd></div>
                </dl>
                <pre>{JSON.stringify(technicalSeo.articleSchema, null, 2)}</pre>
              </div>
            </details>
          </section>
        </div>

        <aside className={e.rail} aria-label="Publishing">
          <section className={e.card}>
            <p className={e.cardKicker}>Publishing</p>
            {blog.status === "Published" ? (
              <>
                <h2 className={e.cardTitle}>Live on the website</h2>
                <p className={e.cardText}>Saving updates the live article. Archive takes it off the website and keeps it here.</p>
              </>
            ) : ready ? (
              <>
                <h2 className={e.cardTitle}>Ready to publish</h2>
                <p className={e.cardText}>{archived ? "Restoring puts it back at the same address." : "Everything required is in place. Nothing goes live until you confirm."}</p>
              </>
            ) : (
              <>
                <h2 className={e.cardTitle}>{blockers.length} {blockers.length === 1 ? "thing" : "things"} before publishing</h2>
                <ul className={e.blockers}>{blockers.map((item) => <li key={item}>{item}</li>)}</ul>
              </>
            )}
            {canEdit && (
              <div className={e.cardActions}>
                {blog.status === "Published" ? (
                  <>
                    <button disabled={saving || !dirty} type="button" onClick={() => void save(blog.status)} className={e.primary}>{saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save changes</button>
                    <button disabled={saving || lifecycle.busy || dirty || !lifecycleTarget} type="button" onClick={() => lifecycleTarget && lifecycle.request("archive", lifecycleTarget)} className={e.ghost} title={dirty ? "Save or discard your changes before archiving." : undefined}><Archive size={15} /> Archive</button>
                  </>
                ) : (
                  <>
                    <button disabled={saving} type="button" onClick={requestPublish} className={e.primary}>{archived ? <ArchiveRestore size={15} /> : <Send size={15} />} {archived ? "Restore and publish" : "Publish manually"}</button>
                    <button disabled={saving || !dirty} type="button" onClick={() => void save(blog.status)} className={e.ghost}>{saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} {dirty ? "Save changes" : "Saved"}</button>
                  </>
                )}
              </div>
            )}
            {canDelete && lifecycleTarget && (
              <button disabled={saving || lifecycle.busy} type="button" onClick={() => lifecycle.request("delete", lifecycleTarget)} className={e.deleteLink}><Trash2 size={13} /> Delete permanently</button>
            )}
          </section>

          {validation.warnings.length > 0 && (
            <section className={e.reminders}>
              <p className={e.cardKicker}>Worth a look</p>
              <ul>{validation.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
            </section>
          )}

          <p className={e.manual}>Articles are written by hand. The dashboard only prepares the technical search details, and nothing publishes on its own.</p>
        </aside>
      </div>

      {canEdit && (
        <div className={e.dock} role="group" aria-label="Article actions">
          <div>
            <b>{dirty ? "Unsaved changes" : "All changes saved"}</b>
            <small>{validation.wordCount.toLocaleString()} words · {blog.status}</small>
          </div>
          <button disabled={saving || !dirty} type="button" onClick={() => void save(blog.status)} className={e.ghost} aria-label="Save changes">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          </button>
          {blog.status === "Published" ? (
            <button disabled={saving || lifecycle.busy || dirty || !lifecycleTarget} type="button" onClick={() => lifecycleTarget && lifecycle.request("archive", lifecycleTarget)} className={e.ghost}>Archive</button>
          ) : (
            <button disabled={saving} type="button" onClick={requestPublish} className={e.primary}>{archived ? "Restore" : "Publish"}</button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={archived ? "Restore and republish this article?" : "Publish this article?"}
        description={archived
          ? `The article and any changes you made go live again at /blog/${blog.slug}.`
          : "This is the manual publishing step. The CMS will mark the Airtable record as published and refresh the public website."}
        confirmLabel={archived ? "Restore and publish" : "Publish article"}
        loading={saving}
        loadingLabel="Saving..."
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => void save("Published")}
      >
        {validation.warnings.length > 0 ? (
          <div><p className="font-bold">You can publish with these reminders:</p><ul className="mt-2 list-disc space-y-1 pl-5">{validation.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div>
        ) : (
          <p>Nothing is generated or published until you confirm.</p>
        )}
      </ConfirmDialog>
      {lifecycle.dialog}
    </div>
  );
}
