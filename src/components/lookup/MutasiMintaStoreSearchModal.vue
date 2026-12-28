<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { format, parseISO } from "date-fns";
import api from "@/services/api";

interface MsmOpen {
  nomor: string;
  tanggal: string;
  storePemintaKode: string;
  storePemintaNama: string;
  dropShipping: string;
  workshopKode: string;
  soNomor: string;
  keterangan: string;
  jumlahItem: number;
  totalQty: number;
}

const emit = defineEmits<{
  (e: "close"): void;
  (e: "msm-selected", nomor: string): void;
}>();

const items = ref<MsmOpen[]>([]);
const loading = ref(true);
const search = ref("");

const headers = [
  { title: "No. MSM", key: "nomor", sortable: false },
  { title: "Tanggal", key: "tanggal", sortable: false },
  { title: "Peminta", key: "storePemintaKode", sortable: false },
  { title: "Jenis", key: "dropShipping", sortable: false, align: "center" as const },
  { title: "Item", key: "jumlahItem", sortable: false, align: "end" as const },
  { title: "Total Qty", key: "totalQty", sortable: false, align: "end" as const },
  { title: "No. SO", key: "soNomor", sortable: false },
  { title: "Keterangan", key: "keterangan", sortable: false },
];

const filteredItems = computed(() => {
  const term = search.value.trim().toLowerCase();
  if (!term) return items.value;
  return items.value.filter((row) =>
    [row.nomor, row.storePemintaKode, row.storePemintaNama, row.soNomor, row.keterangan]
      .join(" ")
      .toLowerCase()
      .includes(term)
  );
});

const formatTanggal = (value: string): string =>
  value ? format(parseISO(value), "dd/MM/yyyy") : "";

const loadItems = async () => {
  loading.value = true;
  try {
    const response = await api.get<MsmOpen[]>("/mutasi-kirim-form/lookup/msm");
    items.value = Array.isArray(response.data) ? response.data : [];
  } catch (error) {
    console.error("Gagal memuat permintaan store:", error);
    items.value = [];
  } finally {
    loading.value = false;
  }
};

const selectMsm = (item: MsmOpen) => {
  emit("msm-selected", item.nomor);
  emit("close");
};

onMounted(loadItems);
</script>

<template>
  <v-dialog :model-value="true" max-width="1000px" persistent @update:model-value="emit('close')">
    <v-card class="dialog-card d-flex flex-column" style="height: 80vh">
      <v-toolbar density="compact" class="modal-toolbar">
        <v-icon icon="mdi-clipboard-arrow-down-outline" class="ms-2 me-1" size="20" />
        <v-toolbar-title class="text-subtitle-1 font-weight-bold">
          Pilih Permintaan Store (MSM)
        </v-toolbar-title>
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" size="small" @click="emit('close')" />
      </v-toolbar>

      <v-card-text class="pa-4 d-flex flex-column flex-grow-1">
        <v-text-field
          v-model="search"
          label="Cari nomor MSM, store peminta, SO, atau keterangan..."
          prepend-inner-icon="mdi-magnify"
          variant="outlined"
          density="compact"
          clearable
          hide-details
          autofocus
          class="mb-3 flex-shrink-0 search-input"
        />

        <v-data-table
          :headers="headers"
          :items="filteredItems"
          :loading="loading"
          :items-per-page="10"
          density="compact"
          fixed-header
          hover
          class="desktop-table flex-grow-1"
        >
          <template #item="{ item }">
            <tr class="msm-row" @click="selectMsm(item)">
              <td>
                <v-chip size="x-small" color="red-darken-2" variant="flat" class="font-weight-bold">
                  {{ item.nomor }}
                </v-chip>
              </td>
              <td>{{ formatTanggal(item.tanggal) }}</td>
              <td>{{ item.storePemintaKode }} - {{ item.storePemintaNama }}</td>
              <td class="text-center">
                <v-chip v-if="item.dropShipping === 'Y'" size="x-small" color="info">
                  Drop Ship → {{ item.workshopKode }}
                </v-chip>
                <span v-else>Reguler</span>
              </td>
              <td class="text-end">{{ item.jumlahItem }}</td>
              <td class="text-end">{{ item.totalQty.toLocaleString("id-ID") }}</td>
              <td>{{ item.soNomor }}</td>
              <td class="text-truncate" style="max-width: 220px">{{ item.keterangan }}</td>
            </tr>
          </template>
          <template #no-data>
            <div class="text-center pa-4">
              Tidak ada permintaan yang menunggu dipenuhi oleh store Anda.
            </div>
          </template>
        </v-data-table>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.dialog-card {
  font-size: 12px;
  border-radius: 12px;
  overflow: hidden;
}

.modal-toolbar {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
}

.modal-toolbar :deep(.v-toolbar-title),
.modal-toolbar :deep(.v-btn) {
  color: #ffffff !important;
}

.search-input :deep(.v-field) {
  border-radius: 8px;
}

.search-input :deep(.v-field--focused .v-field__outline),
.search-input :deep(.v-field--focused .v-label) {
  color: #b71c1c !important;
}

.desktop-table {
  font-size: 11px;
}

.desktop-table :deep(td),
.desktop-table :deep(th) {
  padding: 0 8px !important;
  height: 28px !important;
}

.desktop-table :deep(thead tr th) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: bold !important;
  text-transform: uppercase;
  font-size: 10.5px !important;
  border-bottom: none !important;
}

.msm-row {
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.08) !important;
}

.desktop-table :deep(tbody tr:active) {
  background-color: rgba(183, 28, 28, 0.14) !important;
}
</style>
