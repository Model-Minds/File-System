import { supabase } from "./supabase.js";

const maximumFileSize = 5 * 1024 * 1024;
const allowedFormats = {
  jpg: { mimeType: "image/jpeg" },
  jpeg: { mimeType: "image/jpeg" },
  png: { mimeType: "image/png" },
  webp: { mimeType: "image/webp" },
};

const uploadForm = document.querySelector("#upload-form");
const fileInput = document.querySelector("#image-file");
const dropZone = document.querySelector(".file-picker");
const previewContainer = document.querySelector("#preview-container");
const previewImage = document.querySelector("#image-preview");
const fileDetails = document.querySelector("#file-details");
const uploadButton = document.querySelector("#upload-button");
const uploadButtonLabel = uploadButton.querySelector("span:first-child");
const messageElement = document.querySelector("[data-upload-message]");
const uploadProgress = document.querySelector("#upload-progress");
const uploadProgressLabel = document.querySelector("[data-upload-progress-label]");
const uploadCard = document.querySelector(".upload-card");

let selectedFile = null;
let previewUrl = null;
let selectionVersion = 0;

function showMessage(message, isError) {
  messageElement.textContent = message;
  messageElement.classList.toggle("is-error", Boolean(isError));
  messageElement.classList.toggle("is-success", !isError);
}

function clearPreview() {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  }
  previewImage.removeAttribute("src");
  fileDetails.textContent = "";
  previewContainer.hidden = true;
}

function detectImageFormat(header) {
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return "jpeg";
  }
  if (
    header.length >= 8 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a
  ) {
    return "png";
  }
  if (
    header.length >= 12 &&
    header[0] === 0x52 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x46 &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

async function validateImageFile(file) {
  if (!file || file.size === 0) {
    throw new Error("Choose a non-empty image file.");
  }
  if (file.size > maximumFileSize) {
    throw new Error("The image must be 5 MB or smaller.");
  }

  const extension = file.name.split(".").pop().toLowerCase();
  const format = Object.hasOwn(allowedFormats, extension) ? allowedFormats[extension] : null;
  if (!format) {
    throw new Error("Choose a JPG, JPEG, PNG, or WEBP image.");
  }

  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const detectedFormat = detectImageFormat(header);
  const expectedFormat = extension === "jpg" ? "jpeg" : extension;

  if (!detectedFormat || detectedFormat !== expectedFormat) {
    throw new Error("The selected file does not appear to be a valid image matching its extension.");
  }
  if (file.type && file.type !== format.mimeType) {
    throw new Error("The selected file type does not match its filename.");
  }

  return { extension: extension === "jpg" ? "jpg" : extension, mimeType: format.mimeType };
}

function formatFileSize(size) {
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

async function selectImage(file = fileInput.files[0]) {
  const version = ++selectionVersion;
  selectedFile = null;
  uploadButton.disabled = true;
  showMessage("", false);
  clearPreview();
  uploadCard.classList.remove("is-success");

  if (!file) {
    return;
  }

  try {
    const format = await validateImageFile(file);
    if (version !== selectionVersion) {
      return;
    }

    selectedFile = file;
    previewUrl = URL.createObjectURL(file);
    previewImage.src = previewUrl;
    fileDetails.textContent = `${file.name} · ${formatFileSize(file.size)}`;
    previewContainer.hidden = false;
    uploadButton.disabled = false;
  } catch (error) {
    if (version === selectionVersion) {
      showMessage(error instanceof Error ? error.message : "The selected file could not be validated.", true);
    }
  }
}

function redirectToLogin() {
  window.location.replace("./login.html");
}

function setDropZoneActive(isActive) {
  dropZone.classList.toggle("is-dragging", isActive);
}

async function uploadImage(event) {
  event.preventDefault();
  if (!selectedFile) {
    showMessage("Choose and preview a valid image before uploading.", true);
    return;
  }

  const file = selectedFile;
  const buttonText = uploadButtonLabel.textContent;
  uploadButton.disabled = true;
  uploadButtonLabel.textContent = "Uploading image…";
  uploadButton.setAttribute("aria-busy", "true");
  fileInput.disabled = true;
  uploadProgress.hidden = false;
  uploadProgressLabel.textContent = "In progress";
  uploadCard.classList.remove("is-success");
  showMessage("Uploading your image…", false);

  try {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) {
      showMessage(`Could not verify your session: ${userError.message}`, true);
      if (userError.name === "AuthSessionMissingError") {
        redirectToLogin();
      }
      return;
    }
    if (!user) {
      showMessage("Please log in before uploading an image.", true);
      redirectToLogin();
      return;
    }

    const extension = file.name.split(".").pop().toLowerCase();
    const uploadedPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
    const { error: storageError } = await supabase.storage
      .from("images")
      .upload(uploadedPath, file, {
        contentType: file.type || allowedFormats[extension].mimeType,
        upsert: false,
      });

    if (storageError) {
      throw new Error(`Storage upload failed: ${storageError.message}`);
    }

    const { data: { publicUrl } } = supabase.storage.from("images").getPublicUrl(uploadedPath);
    const { error: insertError } = await supabase.from("images").insert({
      user_id: user.id,
      image_url: publicUrl,
      file_name: uploadedPath,
    });

    if (insertError) {
      let cleanupFailure = null;
      try {
        const { error } = await supabase.storage.from("images").remove([uploadedPath]);
        cleanupFailure = error;
      } catch (error) {
        cleanupFailure = error;
      }

      if (cleanupFailure) {
        const cleanupMessage = cleanupFailure instanceof Error
          ? cleanupFailure.message
          : String(cleanupFailure);
        throw new Error(
          `The image uploaded, but its database record could not be saved: ${insertError.message}. ` +
          `Storage cleanup also failed: ${cleanupMessage}`,
        );
      }
      throw new Error(`The image uploaded but could not be saved to the database: ${insertError.message}`);
    }

    showMessage("Image uploaded successfully.", false);
    uploadCard.classList.add("is-success");
    selectedFile = null;
    fileInput.value = "";
    clearPreview();
  } catch (error) {
    showMessage(error instanceof Error ? error.message : "The image could not be uploaded. Please try again.", true);
  } finally {
    uploadButton.disabled = !selectedFile;
    uploadButtonLabel.textContent = buttonText;
    uploadButton.removeAttribute("aria-busy");
    fileInput.disabled = false;
    uploadProgress.hidden = true;
  }
}

fileInput.addEventListener("change", () => selectImage());
uploadForm.addEventListener("submit", uploadImage);
window.addEventListener("beforeunload", clearPreview);

dropZone.addEventListener("dragenter", (event) => {
  event.preventDefault();
  if (!fileInput.disabled) {
    setDropZoneActive(true);
  }
});
dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  if (!fileInput.disabled) {
    event.dataTransfer.dropEffect = "copy";
    setDropZoneActive(true);
  }
});
dropZone.addEventListener("dragleave", (event) => {
  if (!dropZone.contains(event.relatedTarget)) {
    setDropZoneActive(false);
  }
});
dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  setDropZoneActive(false);
  if (fileInput.disabled) {
    return;
  }

  const file = event.dataTransfer.files[0];
  if (!file) {
    showMessage("Drop an image file to continue.", true);
    return;
  }
  selectImage(file);
});
