// Konfigurasi IndexedDB untuk menyimpan bucket, folder, dan file nyata secara persisten
const DB_NAME = "CloudBucketStorageDB";
const DB_VERSION = 1;
let db = null;

// State aplikasi
let state = {
  buckets: [],
  activeBucketId: null,
  currentPath: "", // "" = root bucket, atau "Data_Mahasiswa"
  searchQuery: ""
};

const ALLOWED_EXTENSIONS = ["pdf", "docx", "xlsx", "jpg", "jpeg"];

// Inisialisasi IndexedDB
function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains("buckets")) {
        database.createObjectStore("buckets", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("items")) {
        const itemStore = database.createObjectStore("items", { keyPath: "id" });
        itemStore.createIndex("bucketId", "bucketId", { unique: false });
      }
    };

    request.onsuccess = (e) => {
      db = e.target.result;
      resolve(db);
    };

    request.onerror = (e) => reject(e.target.error);
  });
}

// Helper Operasi Database
function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbPut(storeName, data) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const req = store.put(data);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbDelete(storeName, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

// Format ukuran byte ke KB / MB
function formatBytes(bytes) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}

// Render ulang seluruh UI
async function renderApp() {
  const buckets = await dbGetAll("buckets");
  const allItems = await dbGetAll("items");
  state.buckets = buckets;

  // Pastikan activeBucketId valid
  if (buckets.length > 0 && !buckets.some((b) => b.id === state.activeBucketId)) {
    state.activeBucketId = buckets[0].id;
    state.currentPath = "";
  } else if (buckets.length === 0) {
    state.activeBucketId = null;
    state.currentPath = "";
  }

  // Render Sidebar Bucket List
  const bucketListEl = document.getElementById("bucket-list");
  bucketListEl.innerHTML = "";

  let totalBytes = 0;
  allItems.forEach((item) => {
    if (item.type === "file") totalBytes += item.size || 0;
  });

  buckets.forEach((bucket) => {
    const countInBucket = allItems.filter((i) => i.bucketId === bucket.id).length;
    const li = document.createElement("li");
    li.className = `bucket-item ${bucket.id === state.activeBucketId ? "active" : ""}`;
    li.innerHTML = `
      <span>${bucket.name}</span>
      <span class="bucket-count">${countInBucket}</span>
    `;
    li.onclick = () => {
      state.activeBucketId = bucket.id;
      state.currentPath = "";
      state.searchQuery = "";
      document.getElementById("search-input").value = "";
      renderApp();
    };
    bucketListEl.appendChild(li);
  });

  document.getElementById("storage-summary").textContent =
    `Total terpakai: ${formatBytes(totalBytes)} di ${buckets.length} bucket`;

  // Tampilkan/sembunyikan workspace aktif
  const emptyWorkspace = document.getElementById("empty-workspace");
  const activeWorkspace = document.getElementById("active-workspace");

  if (!state.activeBucketId) {
    emptyWorkspace.classList.remove("hidden");
    activeWorkspace.classList.add("hidden");
    return;
  }

  emptyWorkspace.classList.add("hidden");
  activeWorkspace.classList.remove("hidden");

  const activeBucket = buckets.find((b) => b.id === state.activeBucketId);
  document.getElementById("current-bucket-title").textContent = activeBucket.name;

  // Render Breadcrumb & Drop Zone Path
  const breadcrumbNav = document.getElementById("breadcrumb-nav");
  const fullPathDisplay = state.currentPath
    ? `${activeBucket.name}/${state.currentPath}/`
    : `${activeBucket.name}/`;

  document.getElementById("drop-zone-text").innerHTML =
    `Seret file ke sini untuk mengunggah ke <strong>${fullPathDisplay}</strong>`;

  if (state.currentPath) {
    const parts = state.currentPath.split("/");
    let html = `<span onclick="navigateToPath('')">${activeBucket.name}</span>`;
    let builtPath = "";
    parts.forEach((part) => {
      builtPath = builtPath ? `${builtPath}/${part}` : part;
      const target = builtPath;
      html += ` / <span onclick="navigateToPath('${target}')">${part}</span>`;
    });
    breadcrumbNav.innerHTML = html;
  } else {
    breadcrumbNav.innerHTML = "";
  }

  // Filter item berdasarkan bucket aktif & pencarian
  const bucketItems = allItems.filter((i) => i.bucketId === state.activeBucketId);
  const query = state.searchQuery.trim().toLowerCase();

  let visibleItems = [];
  if (query) {
    // Pencarian global di dalam bucket aktif (termasuk di dalam subfolder)
    visibleItems = bucketItems.filter((i) => i.name.toLowerCase().includes(query));
  } else {
    // Tampilkan folder & file pada path saat ini
    visibleItems = bucketItems.filter((i) => i.parentPath === state.currentPath);
  }

  // Urutkan folder di atas, lalu file
  visibleItems.sort((a, b) => {
    if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const emptyFolderBox = document.getElementById("empty-folder-box");
  const itemsListEl = document.getElementById("items-list");

  if (visibleItems.length === 0) {
    emptyFolderBox.classList.remove("hidden");
    emptyFolderBox.textContent = query
      ? `Tidak ditemukan file atau folder dengan kata kunci "${state.searchQuery}".`
      : "Folder ini kosong. Unggah file atau buat folder baru.";
    itemsListEl.classList.add("hidden");
  } else {
    emptyFolderBox.classList.add("hidden");
    itemsListEl.classList.remove("hidden");
    itemsListEl.innerHTML = "";

    visibleItems.forEach((item) => {
      const row = document.createElement("div");
      row.className = "item-row";

      const isFolder = item.type === "folder";
      const icon = isFolder ? "📁" : getFileIcon(item.name);
      const pathBadge =
        query && item.parentPath
          ? `<span class="item-path-badge">/${item.parentPath}</span>`
          : "";

      row.innerHTML = `
        <div class="item-info">
          <span class="item-icon">${icon}</span>
          <span class="item-name">${item.name}${pathBadge}</span>
        </div>
        <div class="item-meta">
          <span>${isFolder ? "Folder" : formatBytes(item.size)}</span>
          ${!isFolder ? `<button class="btn btn-outline btn-small btn-download">Unduh</button>` : ""}
          <button class="btn btn-danger-outline btn-small btn-del">Hapus</button>
        </div>
      `;

      // Klik folder untuk masuk
      row.querySelector(".item-info").onclick = () => {
        if (isFolder) {
          const nextPath = item.parentPath ? `${item.parentPath}/${item.name}` : item.name;
          state.searchQuery = "";
          document.getElementById("search-input").value = "";
          navigateToPath(nextPath);
        }
      };

      // Tombol Unduh File
      if (!isFolder) {
        row.querySelector(".btn-download").onclick = (e) => {
          e.stopPropagation();
          const url = URL.createObjectURL(item.blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = item.name;
          a.click();
          URL.revokeObjectURL(url);
        };
      }

      // Tombol Hapus Item
      row.querySelector(".btn-del").onclick = async (e) => {
        e.stopPropagation();
        if (!confirm(`Hapus ${item.type === "folder" ? "folder" : "file"} "${item.name}"?`)) return;
        await deleteItemRecursive(item);
        renderApp();
      };

      itemsListEl.appendChild(row);
    });
  }
}

function getFileIcon(filename) {
  const ext = filename.split(".").pop().toLowerCase();
  if (ext === "pdf") return "📕";
  if (ext === "docx") return "📘";
  if (ext === "xlsx") return "📗";
  if (ext === "jpg" || ext === "jpeg") return "🖼️";
  return "📄";
}

function navigateToPath(path) {
  state.currentPath = path;
  renderApp();
}

async function deleteItemRecursive(targetItem) {
  await dbDelete("items", targetItem.id);
  if (targetItem.type === "folder") {
    const allItems = await dbGetAll("items");
    const folderFullPath = targetItem.parentPath
      ? `${targetItem.parentPath}/${targetItem.name}`
      : targetItem.name;

    const children = allItems.filter(
      (i) =>
        i.bucketId === targetItem.bucketId &&
        (i.parentPath === folderFullPath || i.parentPath.startsWith(folderFullPath + "/"))
    );
    for (const child of children) {
      await dbDelete("items", child.id);
    }
  }
}

// Modal Handler (Buat Bucket & Buat Folder)
let modalMode = null; // "bucket" | "folder"

function openModal(mode) {
  modalMode = mode;
  const overlay = document.getElementById("modal-overlay");
  const title = document.getElementById("modal-title");
  const desc = document.getElementById("modal-desc");
  const input = document.getElementById("modal-input");

  if (mode === "bucket") {
    title.textContent = "Buat Bucket Baru";
    desc.textContent = "Contoh: bucket-akademik, bucket-dosen, bucket-materi, bucket-administrasi, bucket-arsip";
    input.placeholder = "Masukkan nama bucket...";
  } else {
    title.textContent = "Buat Folder Baru";
    desc.textContent = "Contoh: Data_Mahasiswa, Data_Nilai, RPS, Materi_Pengajaran";
    input.placeholder = "Masukkan nama folder...";
  }

  input.value = "";
  overlay.classList.remove("hidden");
  input.focus();
}

function closeModal() {
  document.getElementById("modal-overlay").classList.add("hidden");
  modalMode = null;
}

async function handleModalConfirm() {
  const rawValue = document.getElementById("modal-input").value.trim();
  if (!rawValue) return alert("Nama tidak boleh kosong!");

  if (modalMode === "bucket") {
    const cleanName = rawValue.toLowerCase().replace(/\s+/g, "-");
    if (state.buckets.some((b) => b.name === cleanName)) {
      return alert("Nama bucket sudah ada!");
    }
    const newBucket = {
      id: "bkt_" + Date.now(),
      name: cleanName,
      createdAt: new Date().toISOString()
    };
    await dbPut("buckets", newBucket);
    state.activeBucketId = newBucket.id;
    state.currentPath = "";
  } else if (modalMode === "folder") {
    const cleanFolder = rawValue.replace(/[\/\\]/g, "_");
    const newFolder = {
      id: "fld_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      bucketId: state.activeBucketId,
      parentPath: state.currentPath,
      name: cleanFolder,
      type: "folder",
      createdAt: new Date().toISOString()
    };
    await dbPut("items", newFolder);
  }

  closeModal();
  renderApp();
}

// Proses Upload File (via Tombol maupun Drag & Drop)
async function handleFilesUpload(fileList) {
  if (!state.activeBucketId) return alert("Pilih atau buat bucket terlebih dahulu!");

  let uploadedCount = 0;
  for (const file of fileList) {
    const ext = file.name.split(".").pop().toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      alert(`Format file "${file.name}" tidak didukung. Gunakan PDF, DOCX, XLSX, atau JPG.`);
      continue;
    }

    const fileRecord = {
      id: "fil_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      bucketId: state.activeBucketId,
      parentPath: state.currentPath,
      name: file.name,
      type: "file",
      size: file.size,
      mimeType: file.type,
      blob: file,
      createdAt: new Date().toISOString()
    };

    await dbPut("items", fileRecord);
    uploadedCount++;
  }

  if (uploadedCount > 0) {
    renderApp();
  }
}

// Event Listeners
document.addEventListener("DOMContentLoaded", async () => {
  await initDB();
  await renderApp();

  document.getElementById("btn-create-bucket").onclick = () => openModal("bucket");
  document.getElementById("btn-new-folder").onclick = () => openModal("folder");
  document.getElementById("modal-cancel").onclick = closeModal;
  document.getElementById("modal-confirm").onclick = handleModalConfirm;

  document.getElementById("modal-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleModalConfirm();
    if (e.key === "Escape") closeModal();
  });

  // Hapus Bucket Aktif
  document.getElementById("btn-delete-bucket").onclick = async () => {
    const activeBucket = state.buckets.find((b) => b.id === state.activeBucketId);
    if (!activeBucket) return;
    if (!confirm(`Yakin ingin menghapus "${activeBucket.name}" beserta seluruh isinya?`)) return;

    const allItems = await dbGetAll("items");
    for (const item of allItems) {
      if (item.bucketId === activeBucket.id) {
        await dbDelete("items", item.id);
      }
    }
    await dbDelete("buckets", activeBucket.id);
    state.activeBucketId = null;
    state.currentPath = "";
    renderApp();
  };

  // Trigger Unggah File
  const fileInput = document.getElementById("file-input");
  document.getElementById("btn-upload-trigger").onclick = () => fileInput.click();
  fileInput.onchange = (e) => {
    handleFilesUpload(e.target.files);
    fileInput.value = "";
  };

  // Drag and Drop
  const dropZone = document.getElementById("drop-zone");
  ["dragenter", "dragover"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.add("dragover");
    });
  });

  ["dragleave", "drop"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.remove("dragover");
    });
  });

  dropZone.addEventListener("drop", (e) => {
    if (e.dataTransfer.files.length > 0) {
      handleFilesUpload(e.dataTransfer.files);
    }
  });

  // Pencarian Real-Time
  document.getElementById("search-input").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderApp();
  });
});