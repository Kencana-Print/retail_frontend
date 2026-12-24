<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import api from "@/services/api";
import { useToast } from "vue-toastification";
import { format, parseISO } from "date-fns";
import type { AxiosError } from "axios";
import type { DataTableHeader } from "vuetify";

interface MutasiTerimaLookup {
  nomor: string;
  tanggal: string;
  nomorKirim: string;
  storeAsal: string;
  namaStoreAsal: string | null;
  keterangan: string | null;
}

const emit = defineEmits<{
  (e: "close"): void;
  (e: "mutasi-selected", item: MutasiTerimaLookup): void;
}>();
const toast = useToast();

const items = ref<MutasiTerimaLookup[]>([]);
const loading = ref(true);
const search = ref("");

const headers: DataTableHeader[] = [
  { title: "Nomor Terima", key: "nomor", width: "180px" },
  { title: "Tanggal Terima", key: "tanggal", width: "110px" },
  { title: "Nomor Kirim", key: "nomorKirim", width: "180px" },
  { title: "Store Asal", key: "namaStoreAsal", width: "200px" },
  { title: "Keterangan", key: "keterangan" },
];

const formatDateStr = (dateStr: string) => {
  if (!dateStr) return "-";
  try {
    return format(parseISO(dateStr), "dd/MM/yyyy");
  } catch {
    return dateStr;
  }
};

const filteredItems = computed(() => {
  if (!search.value) return items.value;
  const lower = search.value.toLowerCase();
  return items.value.filter(
    (item) =>
      item.nomor.toLowerCase().includes(lower) ||
      (item.nomorKirim || "").toLowerCase().includes(lower) ||
      (item.namaStoreAsal || "").toLowerCase().includes(lower) ||
      (item.storeAsal || "").toLowerCase().includes(lower) ||
      (item.keterangan || "").toLowerCase().includes(lower)
  );
});

const loadItems = async () => {
  loading.value = true;
  try {
    // Cabang diambil server dari user yang login
    const response = await api.get<MutasiTerimaLookup[]>("/petty-cash-form/lookup/mutasi-terima");
    items.value = response.data;
  } catch (err) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat daftar mutasi terima.");
  } finally {
    loading.value = false;
  }
};

const handleRowClick = (_: Event, row: { item: MutasiTerimaLookup }) => {
  emit("mutasi-selected", row.item);
  emit("close");
};

onMounted(loadItems);
</script>

<template>
  <v-dialog :model-value="true" @update:modelValue="emit('close')" max-width="900px" persistent>
    <v-card class="dialog-card d-flex flex-column" style="height: 70vh">
      <v-toolbar density="compact" class="modal-toolbar">
        <v-icon icon="mdi-truck-delivery-outline" class="ms-2 me-1" size="20"></v-icon>
        <v-toolbar-title class="text-subtitle-1 font-weight-bold">
          Pilih Mutasi Antar Store Terima
        </v-toolbar-title>
        <v-spacer></v-spacer>
        <v-btn icon="mdi-close" @click="emit('close')" variant="text" size="small"></v-btn>
      </v-toolbar>

      <v-card-text class="pa-4 d-flex flex-column flex-grow-1">
        <v-text-field
          v-model="search"
          label="Cari nomor terima, nomor kirim, store asal, atau keterangan..."
          prepend-inner-icon="mdi-magnify"
          variant="outlined"
          density="compact"
          clearable
          hide-details
          autofocus
          class="mb-4 flex-shrink-0 search-input"
        />

        <v-data-table
          :headers="headers"
          :items="filteredItems"
          :loading="loading"
          hover
          density="compact"
          fixed-header
          class="desktop-table flex-grow-1"
          @click:row="handleRowClick"
        >
          <template #[`item.tanggal`]="{ item }">
            {{ formatDateStr(item.tanggal) }}
          </template>

          <template #[`item.namaStoreAsal`]="{ item }">
            {{ item.storeAsal }}<span v-if="item.namaStoreAsal"> - {{ item.namaStoreAsal }}</span>
          </template>

          <template #[`item.keterangan`]="{ item }">
            {{ item.keterangan || "-" }}
          </template>

          <template #no-data>
            <div class="text-center pa-4">Tidak ada data mutasi terima.</div>
          </template>
        </v-data-table>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.dialog-card {
  /* Tema merah lokal, sama dengan InvoiceSearchModal */
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;

  font-size: 11px;
  border-radius: 12px;
  overflow: hidden;
}

.modal-toolbar {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
}
.modal-toolbar :deep(.v-toolbar-title) {
  color: #ffffff;
}
.modal-toolbar :deep(.v-btn) {
  color: #ffffff !important;
}

.search-input :deep(.v-field) {
  border-radius: 8px;
  font-size: 11px;
}
.search-input :deep(.v-field--focused .v-field__outline),
.search-input :deep(.v-field--focused .v-label) {
  color: #b71c1c !important;
}
.search-input :deep(.v-icon) {
  color: rgba(183, 28, 28, 0.7);
}

.desktop-table {
  font-size: 11px;
}
.desktop-table :deep(td),
.desktop-table :deep(th) {
  padding: 0 8px !important;
  height: 28px !important;
}
.desktop-table :deep(td) {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.desktop-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: bold !important;
  text-transform: uppercase;
  font-size: 11px !important;
  border-bottom: 2px solid #8e0000 !important;
}

.desktop-table :deep(tbody tr) {
  cursor: pointer;
  transition: background-color 0.12s ease;
}
.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.025);
}
.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.08) !important;
}
.desktop-table :deep(tbody tr:active) {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

.desktop-table :deep(.v-data-table-footer) {
  display: flex;
  align-items: center;
  padding: 10px 16px !important;
  background-color: rgba(183, 28, 28, 0.03);
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  font-size: 11px;
}
.desktop-table :deep(.v-data-table-footer__items-per-page) {
  margin-right: auto;
  gap: 8px;
}
.desktop-table :deep(.v-data-table-footer__info) {
  font-weight: 600;
  color: rgba(0, 0, 0, 0.65);
  margin: 0 16px;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon) {
  background-color: rgba(183, 28, 28, 0.06);
  border-radius: 8px !important;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon .v-icon) {
  color: #b71c1c;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon.v-btn--disabled) {
  opacity: 0.4;
}
</style>
