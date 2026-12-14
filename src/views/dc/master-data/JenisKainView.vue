<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import MasterSimpleFormModal from "@/components/form/MasterSimpleFormModal.vue";
import * as XLSX from "xlsx";
import type { AxiosError } from "axios";

// --- Tipe Data ---
interface JenisKain {
  Kode: string;
  JenisKain: string;
}

// --- Inisialisasi & State ---
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "201";

const dataList = ref<JenisKain[]>([]);
const loading = ref(true);
const selected = ref<JenisKain[]>([]);
const dialogConfirm = ref(false);
const itemToDelete = ref<JenisKain | null>(null);
const isFormModalVisible = ref(false);
const search = ref("");

// --- Computed Properties ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed<JenisKain | null>(() =>
  isSingleSelected.value ? selected.value[0] : null
);

// --- Konfigurasi Tabel ---
const headers = [
  { title: "Kode", key: "Kode", width: "150px" },
  { title: "Jenis Kain", key: "JenisKain" },
];

// --- Methods ---
const fetchData = async () => {
  loading.value = true;
  selected.value = [];
  try {
    const response = await api.get<JenisKain[]>("/jenis-kain");
    dataList.value = response.data;
  } catch (error: unknown) {
    if (error instanceof Error) {
      toast.error(error.message);
    } else {
      toast.error("Gagal mengambil data.");
    }
  } finally {
    loading.value = false;
  }
};

const handleNew = () => {
  isFormModalVisible.value = true;
};

const handleDelete = () => {
  if (!isSingleSelected.value) return;
  itemToDelete.value = selectedRow.value;
  dialogConfirm.value = true;
};

const confirmDelete = async () => {
  if (!itemToDelete.value) return;
  try {
    const jenisKain = itemToDelete.value.JenisKain;
    const response = await api.delete(`/jenis-kain/${encodeURIComponent(jenisKain)}`);
    toast.success(response.data.message);
    fetchData();
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;

    toast.error(error.response?.data?.message || error.message || "Gagal menghapus data.");
  } finally {
    dialogConfirm.value = false;
    itemToDelete.value = null;
  }
};

const exportData = () => {
  if (dataList.value.length === 0) return toast.warning("Tidak ada data untuk diexport.");
  const worksheet = XLSX.utils.json_to_sheet(dataList.value);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Jenis Kain");
  XLSX.writeFile(workbook, "Export_Jenis_Kain.xlsx");
};

// Dipanggil setelah modal berhasil menyimpan
const onDataSaved = () => {
  fetchData();
};

const handleRowClick = (event: Event, { item }: { item: JenisKain }) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest(".v-selection-control, .v-btn")) return;
  selected.value = selected.value.some((s) => s.Kode === item.Kode) ? [] : [item];
};

onMounted(fetchData);
</script>

<template>
  <PageLayout title="Browse Jenis Kain" icon="mdi-texture-box">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        prepend-icon="mdi-plus"
        class="btn-primary-red"
        @click="handleNew"
        >Baru</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'delete')"
        size="small"
        prepend-icon="mdi-delete"
        class="btn-header-action"
        @click="handleDelete"
        :disabled="!isSingleSelected"
        >Hapus</v-btn
      >
      <v-btn
        size="small"
        class="btn-header-action"
        @click="exportData"
        prepend-icon="mdi-file-excel"
        >Export</v-btn
      >
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <v-text-field
          v-model="search"
          class="search-field"
          placeholder="Cari kode atau jenis kain..."
          prepend-inner-icon="mdi-magnify"
          density="compact"
          variant="outlined"
          hide-details
          clearable
        />
      </div>
      <div class="table-container">
        <AppDataTable
          v-model="selected"
          :headers="headers"
          :items="dataList"
          :loading="loading"
          :search="search"
          item-value="Kode"
          density="compact"
          class="desktop-table"
          fixed-header
          show-select
          return-object
          single-select
          hover
          @click:row="handleRowClick"
        />
      </div>
    </div>

    <MasterSimpleFormModal
      v-if="isFormModalVisible"
      title="Tambah Jenis Kain Baru"
      apiUrl="/jenis-kain"
      label1="Kode"
      field1="Kode"
      label2="Jenis Kain"
      field2="JenisKain"
      @close="isFormModalVisible = false"
      @saved="onDataSaved"
    />

    <v-dialog v-model="dialogConfirm" max-width="400px" persistent>
      <v-card>
        <v-card-title class="text-h6 font-weight-bold">Konfirmasi Hapus</v-card-title>
        <v-card-text>
          Anda yakin ingin menghapus jenis kain: <strong>{{ itemToDelete?.JenisKain }}</strong
          >?
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn text @click="dialogConfirm = false">Batal</v-btn>
          <v-btn color="error" variant="tonal" @click="confirmDelete">Ya, Hapus</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* Layout full height: tabel menggulir sendiri, footer pagination selalu terlihat */
.browse-content {
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
}

.table-container {
  overflow: hidden;
}

.desktop-table {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.desktop-table :deep(.v-table__wrapper) {
  flex-grow: 1;
  height: 100% !important;
}

.search-field {
  flex: none;
  width: 280px;
}
.search-field :deep(.v-field) {
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  box-shadow: none !important;
}
.search-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.3;
}
.search-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.desktop-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;
  border-bottom: 2px solid #8e0000 !important;
  white-space: nowrap;
}
.desktop-table :deep(thead .v-selection-control .v-icon),
.desktop-table :deep(thead .v-icon) {
  color: #ffffff !important;
  opacity: 1;
}
.desktop-table :deep(tbody tr) {
  cursor: pointer;
}
.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.025);
}
.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}
</style>
