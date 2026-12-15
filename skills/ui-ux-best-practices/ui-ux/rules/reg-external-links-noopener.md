# Pair External `target="_blank"` Links with `rel="noopener noreferrer"`

Every external anchor that opens a new tab or window (`target="_blank"`) must include `rel="noopener noreferrer"`, and programmatic `window.open()` calls must pass `"noopener,noreferrer"` in the window features string.

## Why

Without `noopener`, older/embedded webviews expose `window.opener` to the destination page (reverse tabnabbing) and share browsing-context process overhead. Without `noreferrer`, sensitive URL paths/tokens can leak in the `Referer` header.

## Rule

```tsx
<a href={safeHref} target="_blank" rel="noopener noreferrer">
  Documentation
</a>
```

- Combine with `sec-url-scheme-allowlist.md` whenever `href` is dynamic.
- Indicate externally opening links visually and accessibly (e.g., icon + screen-reader text) when unexpected.
