import { supabase } from "./supabase.js";

const pageSize = 24;
const galleryGrid = document.querySelector("#gallery-grid");
const galleryStatus = document.querySelector("#gallery-status");
const emptyState = document.querySelector("#gallery-empty");
const gallerySkeletons = document.querySelector("#gallery-skeletons");
const loadMoreButton = document.querySelector("#load-more");
const accountEmail = document.querySelector("[data-account-email]");
const accountMenuEmail = document.querySelector("[data-account-menu-email]");
const userAvatar = document.querySelector(".user-avatar");
const userMenu = document.querySelector(".user-menu");
const imageDialog = document.querySelector("#image-dialog");
const dialogImage = document.querySelector("#dialog-image");
const dialogCaption = document.querySelector("#dialog-caption");
const closeDialogButton = document.querySelector("#close-image-dialog");
const deleteDialog = document.querySelector("#delete-dialog");
const deleteDialogMessage = document.querySelector("#delete-dialog-message");
const cancelDeleteButton = document.querySelector("#cancel-delete");
const confirmDeleteButton = document.querySelector("#confirm-delete");

let currentUser = null;
let offset = 0;
let hasMore = true;
let isLoading = false;
let pendingDeletion = null;
let isDeleting = false;

function setStatus(message, isError) {
  galleryStatus.textContent = message;
  galleryStatus.hidden = !message;
  galleryStatus.classList.toggle("is-error", Boolean(isError));
}

function getImageUrl(value) {
  if (typeof value !== "string" || !value) {
    return null;
  }

  try {
    const url = new URL(value, window.location.href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function formatUploadDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Upload date unavailable";
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function getUploaderLabel(userId) {
  if (currentUser && userId === currentUser.id && currentUser.email) {
    return currentUser.email;
  }
  return "ImageShare community";
}

function openImagePreview(imageUrl, altText, caption) {
  dialogImage.src = imageUrl;
  dialogImage.alt = altText;
  dialogCaption.textContent = caption;
  imageDialog.showModal();
}

function createImageCard(record) {
  const card = document.createElement("article");
  card.className = "gallery-card";

  const frame = document.createElement("div");
  frame.className = "gallery-image-frame";

  const uploader = getUploaderLabel(record.user_id);
  const imageUrl = getImageUrl(record.image_url);
  const altText = `Image shared by ${uploader}`;
  const uploadDate = formatUploadDate(record.created_at);
  const caption = `${uploader} · ${uploadDate}`;

  if (imageUrl) {
    const imageButton = document.createElement("button");
    imageButton.className = "gallery-image-button";
    imageButton.type = "button";
    imageButton.setAttribute("aria-label", `Open image shared by ${uploader}`);

    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = altText;
    image.loading = "lazy";
    image.decoding = "async";

    image.addEventListener("error", () => {
      const unavailable = document.createElement("span");
      unavailable.className = "image-unavailable";
      unavailable.textContent = "Image unavailable";
      imageButton.replaceWith(unavailable);
    }, { once: true });

    imageButton.append(image);
    imageButton.addEventListener("click", () => openImagePreview(imageUrl, altText, caption));
    frame.append(imageButton);
  } else {
    const unavailable = document.createElement("span");
    unavailable.className = "image-unavailable";
    unavailable.textContent = "Image unavailable";
    frame.append(unavailable);
  }

  const details = document.createElement("div");
  details.className = "gallery-card-details";

  const uploaderElement = document.createElement("p");
  uploaderElement.className = "gallery-uploader";
  uploaderElement.textContent = uploader;

  const dateElement = document.createElement("time");
  dateElement.className = "gallery-date";
  dateElement.dateTime = record.created_at || "";
  dateElement.textContent = uploadDate;

  const metadata = document.createElement("div");
  metadata.className = "gallery-card-metadata";
  metadata.append(uploaderElement, dateElement);
  details.append(metadata);

  if (currentUser && record.user_id === currentUser.id) {
    const deleteButton = document.createElement("button");
    deleteButton.className = "gallery-delete-button";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.setAttribute("aria-label", `Delete image uploaded ${uploadDate}`);
    deleteButton.addEventListener("click", () => requestImageDeletion(record));
    details.append(deleteButton);
  }

  card.append(frame, details);
  return card;
}

function requestImageDeletion(record) {
  if (!currentUser || record.user_id !== currentUser.id || isDeleting) {
    return;
  }

  pendingDeletion = record;
  const fileName = typeof record.file_name === "string" ? record.file_name.split("/").pop() : "this image";
  deleteDialogMessage.textContent = `Delete “${fileName}”? This action cannot be undone.`;
  deleteDialog.showModal();
}

async function deleteImage(record) {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) {
    if (userError.name === "AuthSessionMissingError") {
      window.location.replace("./login.html");
    }
    throw new Error(`Could not verify your session: ${userError.message}`);
  }
  if (!user) {
    window.location.replace("./login.html");
    throw new Error("Please log in before deleting an image.");
  }
  if (!currentUser || user.id !== currentUser.id || record.user_id !== user.id) {
    throw new Error("You can delete only images that you uploaded.");
  }

  const storagePath = record.file_name;
  const pathParts = typeof storagePath === "string" ? storagePath.split("/") : [];
  if (
    pathParts.length !== 2 ||
    pathParts[0] !== user.id ||
    !pathParts[1] ||
    pathParts[1] === "." ||
    pathParts[1] === ".."
  ) {
    throw new Error("The image has an invalid Storage path and cannot be deleted.");
  }

  const { error: storageError } = await supabase.storage.from("images").remove([storagePath]);
  if (storageError) {
    throw new Error(`Could not delete the image from Storage: ${storageError.message}`);
  }

  const { data: deletedRows, error: databaseError } = await supabase
    .from("images")
    .delete()
    .eq("id", record.id)
    .eq("user_id", user.id)
    .select("id");

  if (databaseError) {
    throw new Error(
      `The Storage file was removed, but its database record could not be deleted: ${databaseError.message}`,
    );
  }
  if (!Array.isArray(deletedRows) || deletedRows.length !== 1) {
    throw new Error("The Storage file was removed, but no matching database record was deleted.");
  }
}

async function loadNextPage() {
  if (isLoading || !hasMore) {
    return false;
  }

  isLoading = true;
  loadMoreButton.disabled = true;
  loadMoreButton.textContent = "Loading images…";
  if (offset === 0) {
    gallerySkeletons.hidden = false;
  }
  galleryGrid.setAttribute("aria-busy", "true");
  setStatus(offset === 0 ? "Loading images…" : "Loading more images…", false);

  try {
    const { data, error } = await supabase
      .from("images")
      .select("id,user_id,image_url,file_name,created_at")
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (error) {
      throw error;
    }
    if (!Array.isArray(data)) {
      throw new Error("The gallery response was not a list of images.");
    }

    data.forEach((record, index) => {
      const card = createImageCard(record);
      card.style.setProperty("--card-index", String(index % pageSize));
      galleryGrid.append(card);
    });
    offset += data.length;
    hasMore = data.length === pageSize;
    emptyState.hidden = offset !== 0;
    setStatus("", false);
    loadMoreButton.hidden = !hasMore;
    loadMoreButton.textContent = "Load more images";
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : "An unexpected error occurred.";
    setStatus(`Could not load images. ${message}`, true);
    loadMoreButton.hidden = false;
    loadMoreButton.textContent = offset === 0 ? "Try again" : "Retry loading more";
    return false;
  } finally {
    isLoading = false;
    loadMoreButton.disabled = false;
    gallerySkeletons.hidden = true;
    galleryGrid.setAttribute("aria-busy", "false");
  }
}

async function refreshGallery() {
  galleryGrid.replaceChildren();
  offset = 0;
  hasMore = true;
  emptyState.hidden = true;
  loadMoreButton.hidden = true;
  return loadNextPage();
}

async function confirmImageDeletion() {
  if (!pendingDeletion || isDeleting) {
    return;
  }

  isDeleting = true;
  confirmDeleteButton.disabled = true;
  cancelDeleteButton.disabled = true;
  confirmDeleteButton.textContent = "Deleting…";

  try {
    await deleteImage(pendingDeletion);
    pendingDeletion = null;
    deleteDialog.close();
    const refreshed = await refreshGallery();
    if (refreshed) {
      setStatus("Image deleted successfully.", false);
    } else {
      setStatus(
        `Image deleted successfully, but the gallery could not be refreshed. ${galleryStatus.textContent}`,
        true,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "The image could not be deleted.";
    setStatus(message, true);
    pendingDeletion = null;
    deleteDialog.close();
  } finally {
    isDeleting = false;
    confirmDeleteButton.disabled = false;
    cancelDeleteButton.disabled = false;
    confirmDeleteButton.textContent = "Delete image";
  }
}

async function initializeGallery() {
  try {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error) {
      setStatus(`Could not verify your session. ${error.message}`, true);
      if (error.name === "AuthSessionMissingError") {
        window.location.replace("./login.html");
      }
      return;
    }
    if (!user) {
      window.location.replace("./login.html");
      return;
    }

    currentUser = user;
    accountEmail.textContent = user.email || "Signed in";
    accountMenuEmail.textContent = user.email || "Signed in";
    userAvatar.textContent = (user.email || "U").slice(0, 1).toUpperCase();
    await loadNextPage();
  } catch (error) {
    const message = error instanceof Error ? error.message : "An unexpected error occurred.";
    setStatus(`Could not open the gallery. ${message}`, true);
  }
}

loadMoreButton.addEventListener("click", loadNextPage);
closeDialogButton.addEventListener("click", () => imageDialog.close());
imageDialog.addEventListener("click", (event) => {
  if (event.target === imageDialog) {
    imageDialog.close();
  }
});
confirmDeleteButton.addEventListener("click", confirmImageDeletion);
cancelDeleteButton.addEventListener("click", () => {
  pendingDeletion = null;
  deleteDialog.close();
});
document.addEventListener("click", (event) => {
  if (userMenu.open && !userMenu.contains(event.target)) {
    userMenu.open = false;
  }
});
deleteDialog.addEventListener("close", () => {
  if (!isDeleting) {
    pendingDeletion = null;
  }
});

initializeGallery();
