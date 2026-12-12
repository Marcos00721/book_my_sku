import { useState } from "react";
import { Link } from "react-router-dom";
import { Package } from "lucide-react";
import { useWorkspace } from "../../hooks/WorkspaceContext";
import { useMutation } from "../../hooks/useMutation";
import { useResource } from "../../hooks/useResource";
import { hasRichTextContent } from "../../utils/richText";
import { variantName } from "../customProducts/variantHelpers";
import {
  addLineRequest,
  editLineRequest,
  loadAllVariants,
  productPath,
  productVariantsPath,
} from "../../api/projects";
import { TextEditor } from "../common/TextEditor";
import { ReferenceSelect } from "../workspace/RecordTools";
import {
  Dialog,
  ErrorNotice,
  ListSkeleton,
  SaveFooter,
} from "../workspace/Elements";
import { selectionLabel } from "./lineLabels";
import { sageCapabilities } from "../../services/sage";

const MAX_QUANTITY = 1_000_000;

/**
 * Add a product to a project, or edit a saved product line when `line` is passed.
 * The user types a quantity next to each option they want. Blank = not included.
 */
export function LineDialog({ reference, setRevision, line, close, saved }) {
  const workspace = useWorkspace();
  const mutation = useMutation();
  const isEdit = Boolean(line);

  const [productId, setProductId] = useState(line?.productId || "");
  const [quantities, setQuantities] = useState(() => savedQuantities(line));
  const [note, setNote] = useState(line?.note || "");
  const [formError, setFormError] = useState("");

  const product = useResource(
    productId ? productPath(workspace.base, productId) : null,
  );
  const variants = useResource(
    productId ? productVariantsPath(workspace.base, productId) : null,
    { load: loadAllVariants },
  );
  const rows = buildRows(line, variants.data?.items);
  const locked = mutation.pending || mutation.uncertain;

  function chooseProduct(value) {
    setProductId(value);
    setQuantities({});
    setFormError("");
  }

  function changeQuantity(key, value) {
    // Keep only digits so the field never holds "1e3" or "-5".
    setQuantities((current) => ({
      ...current,
      [key]: value.replace(/\D/g, ""),
    }));
    setFormError("");
  }

  async function submit(event) {
    event.preventDefault();
    const problem = checkQuantities(rows, quantities);
    if (problem) {
      setFormError(problem);
      return;
    }
    const payload = isEdit
      ? buildEditPayload({
          line,
          setRevision,
          rows,
          quantities,
          note,
          product: product.data,
        })
      : buildAddPayload({
          setRevision,
          productId,
          rows,
          quantities,
          note,
          product: product.data,
        });
    if (typeof payload === "string") {
      setFormError(payload);
      return;
    }
    if (!payload) {
      close(); // Nothing changed.
      return;
    }
    const request = isEdit
      ? editLineRequest(workspace.base, reference, line._id, payload)
      : addLineRequest(workspace.base, reference, payload);
    const result = await mutation.run(...request);
    if (result)
      saved(isEdit ? "Product updated." : "Product added to the project.");
  }

  const dirty =
    productId !== (line?.productId || "") ||
    JSON.stringify(quantities) !== JSON.stringify(savedQuantities(line)) ||
    cleanNote(note) !== (line?.note || "");

  return (
    <Dialog
      title={isEdit ? "Edit product" : "Add product"}
      size="lg"
      className="project-line-dialog"
      description={
        isEdit
          ? line.catalog.productName
          : "Search for a product, then enter how many of each size or color your client needs."
      }
      close={close}
      locked={locked}
      hasUnsavedChanges={dirty || mutation.uncertain}
    >
      <form onSubmit={submit} className="project-line-form" noValidate>
        {!isEdit && (
          <ReferenceSelect
            path={`${workspace.base}/products`}
            label="Product"
            required
            compact
            value={productId}
            onChange={chooseProduct}
            query={{ status: "active" }}
            disabled={locked}
            labelFor={(item) =>
              [item.name, item.productCode].filter(Boolean).join(" · ")
            }
          />
        )}
        {!isEdit && !productId && sageCapabilities(workspace).view && (
          <p className="project-help">
            Can’t find it?{" "}
            <Link className="app-link" to="/app/products/sage">
              Import it from SAGE
            </Link>
            , activate the product, then add it here.
          </p>
        )}

        {productId && (
          <section
            className="project-line-options"
            aria-label="Options and quantities"
          >
            <div className="project-section-heading">
              <Package size={18} aria-hidden="true" />
              <h3>Options & quantities</h3>
            </div>
            <p className="project-help">
              {isEdit
                ? "Change a quantity, or clear it to remove that option."
                : "Enter a quantity for each option you need, such as a size or color. Leave the rest blank."}
            </p>
            <ErrorNotice error={product.error} retry={product.reload} />
            <ErrorNotice error={variants.error} retry={variants.reload} />
            {variants.loading && !rows.length ? (
              <ListSkeleton variant="list" label="Loading options…" />
            ) : (
              <OptionRows
                rows={rows}
                quantities={quantities}
                onChange={changeQuantity}
                disabled={locked}
              />
            )}
            {!variants.loading && !rows.length && !variants.error && (
              <p className="muted">
                This product has no available options yet. Add options on the
                product page first.
              </p>
            )}
          </section>
        )}

        {productId && (
          <TextEditor
            label="Note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            compactToolbar
            disabled={locked}
            placeholder="Optional · Anything the team should know about this product"
          />
        )}

        {formError && (
          <p className="field-error project-line-error" role="alert">
            {formError}
          </p>
        )}
        <SaveFooter
          mutation={mutation}
          close={close}
          label={isEdit ? "Save changes" : "Add product"}
          disabled={!productId || product.loading || variants.loading}
        />
      </form>
    </Dialog>
  );
}

function OptionRows({ rows, quantities, onChange, disabled }) {
  return (
    <ul className="project-option-list">
      {rows.map((row) => (
        <li key={row.key} className={quantities[row.key] ? "is-selected" : ""}>
          <label htmlFor={`qty-${row.key}`}>
            <strong>{row.label}</strong>
            {row.saved && <small className="muted">In project</small>}
          </label>
          <input
            id={`qty-${row.key}`}
            className="project-qty-input"
            inputMode="numeric"
            placeholder="Qty"
            aria-label={`Quantity for ${row.label}`}
            value={quantities[row.key] || ""}
            disabled={disabled}
            onChange={(event) => onChange(row.key, event.target.value)}
          />
        </li>
      ))}
    </ul>
  );
}

// ---------- plain helpers (no React) ----------

// Saved options first, then catalog options not yet in the line.
function buildRows(line, variants = []) {
  const savedRows = (line?.selections || []).map((selection) => ({
    key: selection.id,
    label: selectionLabel(selection),
    saved: true,
    selectionId: selection.id,
    variantId: selection.variantId,
    savedQuantity: selection.demandEach,
  }));
  const savedVariantIds = new Set(savedRows.map((row) => row.variantId));
  const newRows = variants
    .filter((variant) => !savedVariantIds.has(variant.id))
    .map((variant) => ({
      key: variant.id,
      label: variantName(variant),
      saved: false,
      variantId: variant.id,
    }));
  return [...savedRows, ...newRows];
}

function savedQuantities(line) {
  const result = {};
  for (const selection of line?.selections || []) {
    if (selection.demandEach != null)
      result[selection.id] = String(selection.demandEach);
  }
  return result;
}

function checkQuantities(rows, quantities) {
  let total = 0;
  for (const row of rows) {
    const value = quantities[row.key];
    if (!value) continue;
    const number = Number(value);
    if (number < 1) return `Quantity for ${row.label} must be at least 1.`;
    total += number;
  }
  if (total > MAX_QUANTITY)
    return "The total quantity for one product can’t be more than 1,000,000.";
  return "";
}

function cleanNote(note) {
  return hasRichTextContent(note) ? note : "";
}

function buildAddPayload({
  setRevision,
  productId,
  rows,
  quantities,
  note,
  product,
}) {
  if (!product) return "Product details are still loading. Please try again.";
  const selections = rows
    .filter((row) => quantities[row.key])
    .map((row) => ({
      variantId: row.variantId,
      demandEach: Number(quantities[row.key]),
    }));
  if (!selections.length) return "Enter a quantity for at least one option.";
  const payload = {
    expectedSetRevision: setRevision,
    productId,
    expectedProductRevision: product.revision,
    expectedSupplierRevision: product.supplier?.revision ?? 0,
    selections,
  };
  if (cleanNote(note)) payload.note = note;
  return payload;
}

// Returns null when nothing changed.
function buildEditPayload({
  line,
  setRevision,
  rows,
  quantities,
  note,
  product,
}) {
  const add = [];
  const update = [];
  const remove = [];
  let needsCatalogCheck = false;

  for (const row of rows) {
    const value = quantities[row.key] ? Number(quantities[row.key]) : null;
    if (!row.saved) {
      if (value) add.push({ variantId: row.variantId, demandEach: value });
    } else if (value === null) {
      if (row.savedQuantity != null) remove.push(row.selectionId);
    } else if (value !== row.savedQuantity) {
      update.push({ selectionId: row.selectionId, demandEach: value });
      // Asking for more than before must be checked against the current catalog.
      if (row.savedQuantity == null || value > row.savedQuantity)
        needsCatalogCheck = true;
    }
  }
  if (add.length) needsCatalogCheck = true;

  const payload = {
    expectedSetRevision: setRevision,
    expectedLineRevision: line.revision,
  };
  const changes = {};
  if (add.length) changes.add = add;
  if (update.length) changes.update = update;
  if (remove.length) changes.remove = remove;
  if (Object.keys(changes).length) payload.changes = changes;

  const newNote = cleanNote(note);
  if (newNote !== (line.note || "")) payload.note = newNote || null;

  if (!payload.changes && payload.note === undefined) return null;
  if (needsCatalogCheck) {
    if (!product)
      return "Product details couldn’t be loaded, so quantities can’t be increased right now.";
    payload.expectedProductRevision = product.revision;
    payload.expectedSupplierRevision = product.supplier?.revision ?? 0;
  }
  return payload;
}
