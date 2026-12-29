import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../../..");

const SCANNED_FOLDERS = [
  "app/(chat)",
  "app/account/memory",
  "app/account/spending",
  "components",
];

/** Screens that show nothing of a chat. */
const SKIPPED_FOLDERS = [
  "analytics",
  "api-docs",
  "billing",
  "blog",
  "developers",
  "landing",
  "landing-v2",
  "marketing",
  "models",
  "quiz",
].map((name) => `components/${name}`);

/** Webvisor sends these as they are, whatever hides the element. */
const RAW_ATTRIBUTES = new Set([
  "alt",
  "aria-description",
  "aria-label",
  "aria-roledescription",
  "aria-valuetext",
  "placeholder",
  "poster",
  "srcSet",
]);

/**
 * `title` is an ordinary prop of many components, so it counts only on elements
 * and on the components that hand it on to one.
 */
const DOM_TITLE_TAG = /^[a-z]|(Action|Button|Image|Item|Link|Trigger)$/;

const TEXT_FIELD_TAGS = new Set([
  "CommandInput",
  "Input",
  "PromptInputTextarea",
  "SidebarInput",
  "Textarea",
  "input",
  "textarea",
]);

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "color",
  "file",
  "hidden",
  "radio",
  "range",
]);

const INTRINSIC_TAG = /^[a-z]/;
const TRANSLATOR_NAME = /^t([A-Z]\w*)?$/;

/** Each entry needs a reason why no text of the user can be in it. */
const ALLOWED = new Set<string>([
  // The shell of the public site: static copy. The folder stays scanned,
  // because its forms are.
  "components/site-v2/breadcrumbs.tsx: aria-label={siteBreadcrumbs.label}",
  "components/site-v2/mobile-menu.tsx: aria-label={landingV2Header.openMenu}",
  "components/site-v2/mobile-menu.tsx: aria-label={landingV2Header.closeMenu}",
  "components/site-v2/mobile-menu.tsx: aria-label={landingV2Header.navLabel}",
  "components/site-v2/site-footer.tsx: aria-label={label}",
  "components/site-v2/site-header.tsx: aria-label={landingV2Header.navLabel}",
  // A picture of our own beside the sign-in forms.
  "components/site-v2/auth/auth-media.tsx: <Image src={media.imageSrc}> without unoptimized",
  // The public pages under /models: our own copy, model names and renders.
  "components/site-v2/models/catalog-search.tsx: aria-label={modelsSearchContent.label}",
  "components/site-v2/models/catalog-search.tsx: placeholder={modelsSearchContent.placeholder}",
  "components/site-v2/models/catalog-view.tsx: aria-label={modelsCatalogContent.sectionsNavLabel}",
  "components/site-v2/models/landing/other-models.tsx: <Image src={sample.src}> without unoptimized",
  "components/site-v2/models/media-view.tsx: alt={sample.alt}",
  "components/site-v2/models/media-view.tsx: <Image src={sample.src}> without unoptimized",
  "components/site-v2/models/model-list.tsx: data-search={toSearchText(model)}",
  // The public site's own renders, section names and headings: no user text.
  "components/site-v2/developers/developers-details.tsx: data-section={section}",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the source text of an expression
  "components/site-v2/models/catalog-view.tsx: data-section={`catalog_${section.id}`}",
  "components/site-v2/models/hover-video.tsx: alt={label}",
  "components/site-v2/models/hover-video.tsx: <Image src={poster}> without unoptimized",
  "components/site-v2/models/media-view.tsx: poster={sample.src}",
  // The wrappers of the text fields: their callers are checked.
  "components/elements/prompt-input.tsx: <Textarea> without ym-disable-keys",
  "components/elements/prompt-input.tsx: placeholder={placeholder}",
  "components/ui/input.tsx: <input> without ym-disable-keys",
  "components/ui/textarea.tsx: <textarea> without ym-disable-keys",
  "components/ui/sidebar.tsx: <Input> without ym-disable-keys",
  "components/password-input.tsx: placeholder={placeholder}",
  "components/projects/sheets/name-field.tsx: placeholder={placeholder}",
  // The sign-in forms, which no chat screen shows.
  "components/auth-form.tsx: <Input> without ym-disable-keys",
  // Fixed words that the caller translated.
  "components/composer/attachment-item.tsx: aria-label={label}",
  "components/composer/attachment-item.tsx: aria-label={openLabel}",
  "components/elements/document-preview.tsx: aria-label={openLabel}",
  "components/elements/document-preview.tsx: title={openLabel}",
  "components/elements/document-preview.tsx: aria-label={downloadLabel}",
  "components/elements/document-preview.tsx: title={downloadLabel}",
  "components/elements/media-preview.tsx: aria-label={label}",
  "components/elements/media-preview.tsx: title={label}",
  "components/elements/media-preview.tsx: aria-label={downloadLabel}",
  "components/elements/media-preview.tsx: title={downloadLabel}",
  "components/projects/home/project-aside.tsx: aria-label={actionLabel}",
  "components/sidebar-toggle.tsx: aria-label={label}",
  "components/ui/bottom-sheet/sheet-header.tsx: aria-label={buttonLabel}",
  "components/ui/sliding-segments.tsx: aria-label={ariaLabel}",
  "components/questions/answer-field.tsx: aria-label={label}",
  "components/questions/answer-field.tsx: placeholder={placeholder}",
  // Yes or no.
  "components/questions/own-answer-row.tsx: data-selected={draft.isOwnChosen}",
  "components/questions/question-option.tsx: data-selected={isChecked}",
  // A radio button or a checkbox: nothing is typed into it.
  "components/questions/own-answer-row.tsx: <input> without ym-disable-keys",
  "components/questions/question-option.tsx: <input> without ym-disable-keys",
  // A number.
  "components/projects/home/capacity-bar.tsx: aria-label={label}",
  // The name of a service from our own list.
  'components/integrations/integration-action-card.tsx: aria-label={t("label", { service: data.serviceName })}',
  // The model picker: names of our models and of their settings.
  "components/ui/model-selector/home-settings-desktop.tsx: aria-label={title}",
  "components/ui/model-selector/media-settings-controls.tsx: aria-label={ariaLabel}",
  "components/ui/model-selector/media-settings-controls.tsx: aria-label={ariaFor(option)}",
  "components/ui/model-selector/model-meters.tsx: title={title}",
  'components/ui/model-selector/model-row.tsx: aria-label={labelParts.join(", ")}',
  "components/ui/model-selector/setting-view.tsx: aria-label={title}",
  "components/ui/model-selector/sort-header.tsx: title={nextCaption}",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the source text of an expression
  'components/ui/model-selector/sort-header.tsx: aria-label={isColumnActive ? t("activeLabel", { column: columnLabel, order: lowerFirst(t(`caption.${sort}`)), }) : t("inactiveLabel", { column: columnLabel })}',
  "components/ui/model-selector/trigger.tsx: aria-label={accessibleName}",
  // Our own logo.
  'components/auth-page-layout.tsx: <Image src="/icon.png"> without unoptimized',
  // Flags, states and sizes of our own components.
  "components/composer/composer-frame.tsx: data-animated={isAnimated}",
  "components/composer/composer-frame.tsx: data-expanded={expansion.isExpanded}",
  "components/composer/composer-frame.tsx: data-moving={expansion.isMoving}",
  "components/message.tsx: data-role={message.role}",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the source text of an expression
  "components/message.tsx: data-testid={`message-${message.role}`}",
  "components/message.tsx: data-role={role}",
  "components/toast.tsx: data-type={type}",
  "components/ui/bottom-sheet/sheet-card.tsx: data-picker-opens={opensView}",
  "components/ui/bottom-sheet/sheet-header.tsx: data-picker-back={backTarget}",
  "components/ui/bottom-sheet/view-frame.tsx: data-picker-view={view}",
  "components/ui/model-selector/back-button.tsx: data-picker-back={backTarget}",
  'components/ui/sidebar.tsx: data-collapsible={state === "collapsed" ? collapsible : ""}',
  "components/ui/sidebar.tsx: data-side={side}",
  "components/ui/sidebar.tsx: data-state={state}",
  "components/ui/sidebar.tsx: data-variant={variant}",
  "components/ui/sidebar.tsx: data-active={isActive}",
  "components/ui/sidebar.tsx: data-size={size}",
  // Ids, and test ids made of fixed words.
  "components/memory/fact-row.tsx: data-fact-edit={fact.id}",
  "components/memory/fact-row.tsx: data-fact-forget={fact.id}",
  "components/projects/home/project-aside.tsx: data-testid={testId}",
  "components/projects/home/project-tiles.tsx: data-testid={testId}",
  "components/projects/list/row-actions.tsx: data-project-menu={project.id}",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the source text of an expression
  "components/ui/model-selector/model-row.tsx: data-testid={`model-option-${model.id}`}",
]);

const listSources = (folder: string): string[] =>
  readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;

    if (entry.isDirectory()) {
      const isSkipped =
        entry.name === "__tests__" || SKIPPED_FOLDERS.includes(path);
      return isSkipped ? [] : listSources(path);
    }
    return path.endsWith(".tsx") ? [path] : [];
  });

/** The name `next/image` is imported under, if the file imports it. */
const findImageName = (source: ts.SourceFile): string | undefined =>
  source.statements
    .filter(ts.isImportDeclaration)
    .find(
      ({ moduleSpecifier }) =>
        ts.isStringLiteral(moduleSpecifier) &&
        moduleSpecifier.text === "next/image"
    )?.importClause?.name?.text;

/** Without `unoptimized` it gets a `srcset`, whose chosen address is sent. */
const findOptimizedImage = (
  element: Element,
  tag: string,
  imageName: string | undefined
): string[] => {
  if (tag !== imageName || readAttribute(element, "unoptimized")) {
    return [];
  }
  const src = readAttribute(element, "src")?.initializer?.getText() ?? "";
  return [`<${tag} src=${src}> without unoptimized`];
};

/** A literal, or a translation that takes no parameters, or a choice of those. */
const isFixedText = (node: ts.Expression): boolean => {
  if (ts.isStringLiteralLike(node)) {
    return true;
  }
  if (ts.isParenthesizedExpression(node)) {
    return isFixedText(node.expression);
  }
  if (ts.isConditionalExpression(node)) {
    return isFixedText(node.whenTrue) && isFixedText(node.whenFalse);
  }
  if (ts.isIdentifier(node)) {
    return node.text === "undefined";
  }
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    TRANSLATOR_NAME.test(node.expression.text) &&
    node.arguments.length === 1
  );
};

type Element = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

const readAttribute = (
  element: Element,
  name: string
): ts.JsxAttribute | undefined =>
  element.attributes.properties.find(
    (property): property is ts.JsxAttribute =>
      ts.isJsxAttribute(property) && property.name.getText() === name
  );

const isRawAttribute = (tag: string, name: string): boolean =>
  RAW_ATTRIBUTES.has(name) ||
  name.startsWith("data-") ||
  // A component's `download` prop is not the attribute.
  (name === "download" && INTRINSIC_TAG.test(tag)) ||
  (name === "title" && DOM_TITLE_TAG.test(tag)) ||
  // Webvisor masks the `src` of `<img>` and `<video>` only.
  (name === "src" && tag === "source");

const findRawText = (element: Element, tag: string): string[] =>
  element.attributes.properties.flatMap((property) => {
    if (!ts.isJsxAttribute(property)) {
      return [];
    }
    const name = property.name.getText();
    const value = property.initializer;
    const expression =
      value && ts.isJsxExpression(value) ? value.expression : undefined;

    if (!(expression && isRawAttribute(tag, name))) {
      return [];
    }
    return isFixedText(expression)
      ? []
      : [`${name}={${expression.getText().replace(/\s+/g, " ")}}`];
  });

const findUnmaskedField = (element: Element, tag: string): string[] => {
  if (!TEXT_FIELD_TAGS.has(tag)) {
    return [];
  }
  const type = readAttribute(element, "type")?.initializer?.getText() ?? "";
  const isTextField = !NON_TEXT_INPUT_TYPES.has(type.replaceAll('"', ""));
  const className = readAttribute(element, "className")?.getText() ?? "";

  return isTextField && !className.includes("ym-disable-keys")
    ? [`<${tag}> without ym-disable-keys`]
    : [];
};

const scanFile = (path: string): string[] => {
  const source = ts.createSourceFile(
    path,
    readFileSync(join(ROOT, path), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const imageName = findImageName(source);
  const findings: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      findings.push(
        ...findRawText(node, tag),
        ...findUnmaskedField(node, tag),
        ...findOptimizedImage(node, tag, imageName)
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  return findings.map((finding) => `${path}: ${finding}`);
};

describe("what Webvisor gets from the attributes of the chat screens", () => {
  const findings = SCANNED_FOLDERS.flatMap(listSources).flatMap(scanFile);

  it("is no text of the user and no keystroke", () => {
    const unexpected = findings.filter((finding) => !ALLOWED.has(finding));

    expect(
      unexpected,
      "Webvisor sends title, alt, aria-label and placeholder as they are. Put the user's text " +
        "into the page (sr-only, aria-labelledby, NameTooltip) and give text fields the " +
        "ym-disable-keys class. A value that can never hold user text goes into ALLOWED with " +
        `a reason. See ${relative(ROOT, resolve(__dirname, "../CLAUDE.md"))}.`
    ).toEqual([]);
  });

  it("allows nothing that is gone", () => {
    expect([...ALLOWED].filter((entry) => !findings.includes(entry))).toEqual(
      []
    );
  });
});
