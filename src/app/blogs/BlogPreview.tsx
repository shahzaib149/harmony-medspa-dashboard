"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ClipboardCheck,
  ExternalLink,
  FilePenLine,
  Loader2,
  MoreHorizontal,
  Send,
  Trash2,
  Undo2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { blogSiteUrl, validateBlog } from "@/lib/blogs/seo";
import { type BlogContentBlock, type BlogRecord, type BlogStatus, type BlogTextBlock } from "@/lib/blogs/types";
import BlogImage from "@/app/blogs/BlogImage";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Toast } from "@/components/ui/Toast";
import { useBlogLifecycle } from "@/app/blogs/useBlogLifecycle";
import a from "./article.module.css";
import PersonAvatar from "@/components/ui/PersonAvatar";
import { useTeam } from "@/lib/team/use-team";

const STATE: Record<BlogStatus, { label: string; className: string }> = {
  Published: { label: "Live on website", className: a.live },
  Draft: { label: "Draft, not on website yet", className: a.draft },
  "In Review": { label: "In clinic review, not on website yet", className: a.review },
  Archived: { label: "Archived, hidden from website", className: a.archived },
};

function textLines(value: string) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function formatDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date);
}


function wordCount(blocks: BlogContentBlock[]) {
  return blocks.reduce((total, block) => {
    if (block.type === "image") return total;
    if (block.type === "faq") return total + block.items.reduce((n, item) => n + `${item.question} ${item.answer}`.split(/\s+/).filter(Boolean).length, 0);
    return total + block.text.split(/\s+/).filter(Boolean).length;
  }, 0);
}

/** Shows a website link as a readable path, e.g. "/hormone-replacement-therapy". */
function shortPath(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.pathname === "/" ? parsed.hostname.replace(/^www\./, "") : parsed.pathname;
  } catch {
    return url;
  }
}

function ArticleBlock({ block }: { block: BlogContentBlock }) {
  if (block.type === "heading2") return <h2>{block.text}</h2>;
  if (block.type === "heading3") return <h3>{block.text}</h3>;
  if (block.type === "bulleted-list") return <ul>{textLines(block.text).map((line, index) => <li key={`${block.id}-${index}`}>{line}</li>)}</ul>;
  if (block.type === "numbered-list") return <ol>{textLines(block.text).map((line, index) => <li key={`${block.id}-${index}`}>{line}</li>)}</ol>;
  if (block.type === "quote") return <blockquote>{block.text}</blockquote>;
  if (block.type === "image") {
    if (!block.url) return null;
    return (
      <figure>
        <BlogImage url={block.url} alt={block.alt} />
        {block.caption && <figcaption>{block.caption}</figcaption>}
      </figure>
    );
  }
  if (block.type === "faq") {
    const items = block.items.filter((item) => item.question.trim() || item.answer.trim());
    if (!items.length) return null;
    return (
      <section className={a.faq} aria-labelledby={`faq-${block.id}`}>
        <h2 id={`faq-${block.id}`}>Frequently asked questions</h2>
        {items.map((item, index) => (
          <details key={item.id} open={index === 0}>
            <summary>{item.question || "Untitled question"}</summary>
            <p>{item.answer}</p>
          </details>
        ))}
      </section>
    );
  }
  return <p>{block.text}</p>;
}

function MoreMenu({ items }: { items: { key: string; label: string; hint: string; icon: ReactNode; danger?: boolean; onSelect: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const closeOutside = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("keydown", closeOnKey);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("keydown", closeOnKey);
    };
  }, [open]);

  if (!items.length) return null;
  return (
    <div className={a.menuWrap} ref={rootRef}>
      <button ref={triggerRef} type="button" className={a.more} aria-label="More article actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <MoreHorizontal size={17} />
      </button>
      {open && (
        <div className={a.menu} role="menu" aria-label="Article actions">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className={`${a.menuItem} ${item.danger ? a.danger : ""}`}
              onClick={() => { setOpen(false); item.onSelect(); }}
            >
              {item.icon}
              <span>{item.label}<small>{item.hint}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function BlogPreview({
  blog: initialBlog,
  canEdit,
  canDelete = false,
  siteUrl,
}: {
  blog: BlogRecord;
  canEdit: boolean;
  canDelete?: boolean;
  siteUrl?: string;
}) {
  const router = useRouter();
  const { photoFor } = useTeam();
  const [blog, setBlog] = useState(initialBlog);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [toast, setToast] = useState<{ variant: "success" | "warning" | "danger"; message: string } | null>(null);
  const publicUrl = `${blogSiteUrl(siteUrl)}/blog/${blog.slug}`;
  const published = blog.status === "Published";
  const archived = blog.status === "Archived";
  const inReview = blog.status === "In Review";
  const unpublished = blog.status === "Draft" || inReview;

  // Draft ⇄ In Review. Neither status is visible on the website.
  async function moveReview(action: "review" | "draft") {
    setReviewBusy(true);
    try {
      const response = await fetch(`/api/airtable/blogs/${encodeURIComponent(blog.id)}/status`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await response.json().catch(() => ({})) as { blog?: BlogRecord; error?: string };
      if (!response.ok || !body.blog) throw new Error(body.error || "The status could not be changed.");
      setBlog(body.blog);
      setToast({ variant: "success", message: action === "review" ? "Submitted for clinic review. It stays hidden from the website." : "Moved back to draft." });
      router.refresh();
    } catch (error) {
      setToast({ variant: "danger", message: error instanceof Error ? error.message : "The status could not be changed." });
    } finally {
      setReviewBusy(false);
    }
  }

  const lifecycle = useBlogLifecycle({
    onToast: setToast,
    onChanged: (next) => {
      setBlog(next);
      router.refresh();
    },
    onDeleted: () => router.replace("/blogs"),
  });
  const lifecycleTarget = { id: blog.id, title: blog.title, slug: blog.slug, status: blog.status };

  const publishInput = useMemo(() => ({
    title: blog.title,
    slug: blog.slug,
    status: "Published" as const,
    primaryKeyword: blog.primaryKeyword,
    category: blog.category,
    tags: blog.tags,
    excerpt: blog.excerpt,
    content: blog.content,
    seoTitle: blog.seoTitle,
    metaDescription: blog.metaDescription,
    relatedServiceUrl: blog.relatedServiceUrl,
    relatedArticleUrls: blog.relatedArticleUrls,
    ctaLabel: blog.ctaLabel,
    ctaUrl: blog.ctaUrl,
  }), [blog]);
  const validation = useMemo(() => validateBlog(publishInput), [publishInput]);

  function requestPublish() {
    if (validation.errors.length) {
      setToast({ variant: "danger", message: `This draft needs attention before publishing: ${validation.errors[0]}` });
      return;
    }
    setConfirmPublish(true);
  }

  async function publishArticle() {
    setPublishing(true);
    try {
      const response = await fetch(`/api/airtable/blogs/${blog.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(publishInput),
      });
      const body = await response.json() as { blog?: BlogRecord; error?: string; publicationSync?: { ok: boolean; message?: string } };
      if (!response.ok || !body.blog) throw new Error(body.error || "Article could not be published.");
      setBlog(body.blog);
      setConfirmPublish(false);
      setToast(body.publicationSync && !body.publicationSync.ok
        ? { variant: "warning", message: `Published in Airtable, but the website refresh is pending. ${body.publicationSync.message || "Please check the publishing connection."}` }
        : { variant: "success", message: "Article published and the public website was refreshed." });
      router.refresh();
    } catch (error) {
      setToast({ variant: "danger", message: error instanceof Error ? error.message : "Article could not be published." });
    } finally {
      setPublishing(false);
    }
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setToast({ variant: "success", message: "Website address copied." });
    } catch {
      setToast({ variant: "warning", message: "Copy did not work in this browser. Select the address and copy it instead." });
    }
  }

  const featuredImage = blog.content.find(
    (block): block is Extract<BlogContentBlock, { type: "image" }> => block.type === "image" && Boolean(block.url),
  ) || null;
  const bodyBlocks = blog.content.filter((block) => block.id !== featuredImage?.id);
  const hasText = bodyBlocks.some((block) => block.type !== "image" && (block.type === "faq" ? block.items.length > 0 : Boolean((block as BlogTextBlock).text?.trim())));
  const minutes = Math.max(1, Math.round(wordCount(blog.content) / 230));
  const state = STATE[blog.status] ?? STATE.Draft;
  const author = published ? blog.updatedBy || blog.createdBy : blog.updatedBy || blog.createdBy;
  const firstName = author ? author.split(/\s+/)[0] : "";

  const menuItems = [
    ...(canEdit && published ? [{
      key: "archive", label: "Archive", hint: "Hide from website, keep here", icon: <Archive size={15} />,
      onSelect: () => lifecycle.request("archive", lifecycleTarget),
    }] : []),
    ...(canEdit && inReview ? [{
      key: "draft", label: "Back to draft", hint: "Take it out of clinic review", icon: <Undo2 size={15} />,
      onSelect: () => void moveReview("draft"),
    }] : []),
    ...(canDelete ? [{
      key: "delete", label: "Delete permanently", hint: "Cannot be undone", icon: <Trash2 size={15} />, danger: true,
      onSelect: () => lifecycle.request("delete", lifecycleTarget),
    }] : []),
  ];

  const seoTitleLength = blog.seoTitle.trim().length;
  const metaLength = blog.metaDescription.trim().length;

  return (
    <div className={a.page}>
      <div className={a.top}>
        <Link href="/blogs" className={a.back}><ArrowLeft size={16} aria-hidden="true" /> Blog library</Link>
        <div className={a.actions}>
          {canEdit && blog.status === "Draft" && (
            <button type="button" className={a.btn} disabled={reviewBusy} onClick={() => void moveReview("review")}>
              {reviewBusy ? <Loader2 size={15} className="animate-spin" /> : <ClipboardCheck size={15} />} Submit for review
            </button>
          )}
          {canEdit && unpublished && (
            <button type="button" className={`${a.btn} ${a.primary}`} disabled={publishing} onClick={requestPublish}>
              {publishing ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} {publishing ? "Publishing…" : "Publish"}
            </button>
          )}
          {canEdit && archived && (
            <button type="button" className={`${a.btn} ${a.primary}`} disabled={lifecycle.busy} onClick={() => lifecycle.request("restore", lifecycleTarget)}>
              <ArchiveRestore size={15} /> Restore and publish
            </button>
          )}
          {canEdit && (
            <Link href={`/blogs/${blog.id}/edit`} className={`${a.btn} ${published ? a.primary : ""}`}>
              <FilePenLine size={15} /> Edit article
            </Link>
          )}
          {published && (
            <a className={a.btn} href={publicUrl} target="_blank" rel="noreferrer">
              View on website <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
          <MoreMenu items={menuItems} />
        </div>
      </div>

      <div className={a.statusline}>
        <span className={`${a.state} ${state.className}`}><i aria-hidden="true" />{state.label}</span>
        {published && blog.publishedAt && <><span className={a.sep} aria-hidden="true" />Published {formatDate(blog.publishedAt)}</>}
        {blog.updatedAt && <><span className={a.sep} aria-hidden="true" />Last edited {formatDate(blog.updatedAt)}{blog.updatedBy ? ` by ${blog.updatedBy.split(/\s+/)[0]}` : ""}</>}
      </div>

      <div className={a.layout}>
        <article className={a.art} aria-label="Article preview">
          <p className={a.kicker}>{blog.category || "Uncategorized"}</p>
          <h1 className={a.title}>{blog.title || "Untitled article"}</h1>
          {blog.excerpt && <p className={a.dek}>{blog.excerpt}</p>}
          <div className={a.byline}>
            {author && <PersonAvatar name={author} src={photoFor(author)} size={30} />}
            <span>
              {published ? "Published" : "Edited"} <b>{formatDate(published ? blog.publishedAt || blog.updatedAt : blog.updatedAt)}</b>
              {firstName ? ` by ${author}` : ""}
            </span>
            <span className={a.sep} aria-hidden="true" />
            <span>{minutes} min read</span>
          </div>

          {featuredImage && (
            <figure className={a.cover}>
              <BlogImage url={featuredImage.url} alt={featuredImage.alt} />
              {featuredImage.caption && <figcaption>{featuredImage.caption}</figcaption>}
            </figure>
          )}

          <div className={a.prose}>
            {hasText
              ? bodyBlocks.map((block) => <ArticleBlock key={block.id} block={block} />)
              : <p className={a.empty}>No article content has been added yet.</p>}
          </div>

          {blog.ctaLabel && blog.ctaUrl && (
            <aside className={a.cta} aria-label="Call to action at the end of the article">
              <div>
                <p className={a.ctaKicker}>At the end of the article</p>
                <h3>Ready to take the next step?</h3>
              </div>
              <a href={blog.ctaUrl} target="_blank" rel="noreferrer">{blog.ctaLabel} <ExternalLink size={13} aria-hidden="true" /></a>
            </aside>
          )}
        </article>

        <aside className={a.rail} aria-labelledby="article-details-title">
          <p id="article-details-title" className={a.railHead}>Article details</p>
          <dl>
            <div className={a.item}>
              <dt>{published ? "Website address" : archived ? "Reserved address" : "Planned address"}</dt>
              <dd>
                {published
                  ? <a href={publicUrl} target="_blank" rel="noreferrer" className={a.mono}>/blog/{blog.slug}</a>
                  : <span className={a.mono}>/blog/{blog.slug || "not set"}</span>}
                <br />
                <button type="button" className={a.copy} onClick={() => void copyAddress()}>Copy address</button>
              </dd>
            </div>
            <div className={a.item}><dt>Primary keyword</dt><dd>{blog.primaryKeyword || <span className={a.muted}>Not set</span>}</dd></div>
            <div className={a.item}>
              <dt>Search title</dt>
              <dd>
                {blog.seoTitle || <span className={a.muted}>Not set</span>}
                {seoTitleLength > 0 && <span className={`${a.count} ${seoTitleLength > 60 ? a.countWarn : ""}`}>{seoTitleLength} characters</span>}
              </dd>
            </div>
            <div className={a.item}>
              <dt>Search description</dt>
              <dd>
                {blog.metaDescription || <span className={a.muted}>Not set</span>}
                {metaLength > 0 && <span className={`${a.count} ${metaLength > 160 || metaLength < 70 ? a.countWarn : ""}`}>{metaLength} characters</span>}
              </dd>
            </div>
            {blog.tags.length > 0 && <div className={a.item}><dt>Tags</dt><dd>{blog.tags.join(", ")}</dd></div>}
            <div className={a.item}>
              <dt>Service it links to</dt>
              <dd>{blog.relatedServiceUrl
                ? <a href={blog.relatedServiceUrl} target="_blank" rel="noreferrer">{shortPath(blog.relatedServiceUrl)}</a>
                : <span className={a.muted}>None yet</span>}</dd>
            </div>
            <div className={a.item}><dt>Related articles</dt><dd>{blog.relatedArticleUrls.length ? `${blog.relatedArticleUrls.length} linked` : <span className={a.muted}>None linked</span>}</dd></div>
            <div className={a.item}><dt>Created</dt><dd className={a.person}>{blog.createdBy && <PersonAvatar name={blog.createdBy} src={photoFor(blog.createdBy)} size={22} />}<span>{formatDate(blog.createdAt)}{blog.createdBy ? ` by ${blog.createdBy}` : ""}</span></dd></div>
            <div className={a.item}><dt>Last edited</dt><dd className={a.person}>{blog.updatedBy && <PersonAvatar name={blog.updatedBy} src={photoFor(blog.updatedBy)} size={22} />}<span>{formatDate(blog.updatedAt)}{blog.updatedBy ? ` by ${blog.updatedBy}` : ""}</span></dd></div>
          </dl>

          <div className={a.ready}>
            <p className={a.railHead}>{published ? "Publishing checks" : "Before publishing"}</p>
            <ul>
              {validation.errors.map((message) => <li key={`e-${message}`} className={a.error}>{message}</li>)}
              {validation.warnings.map((message) => <li key={`w-${message}`} className={a.warn}>{message}</li>)}
              {!validation.errors.length && !validation.warnings.length && <li>Everything needed for search and the website is in place.</li>}
            </ul>
          </div>
        </aside>
      </div>

      {toast && <Toast variant={toast.variant} message={toast.message} onClose={() => setToast(null)} />}
      <ConfirmDialog
        open={confirmPublish}
        title="Publish this article?"
        description="This will publish the draft and refresh the public Harmony website."
        confirmLabel="Publish article"
        loading={publishing}
        loadingLabel="Publishing…"
        onCancel={() => setConfirmPublish(false)}
        onConfirm={() => void publishArticle()}
      >
        {validation.warnings.length > 0 ? (
          <div>
            <p className="font-bold">Review these reminders:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">{validation.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
          </div>
        ) : (
          <p>The article has passed publishing validation and is ready to go live.</p>
        )}
      </ConfirmDialog>
      {lifecycle.dialog}
    </div>
  );
}
