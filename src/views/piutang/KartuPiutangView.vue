<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import CustomerSearchModal from "@/components/lookup/CustomerSearchModal.vue";
import KartuPiutangDetailModal from "@/components/modal/KartuPiutangDetailModal.vue";
import type { AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatRupiah } from "@/utils/formatRupiah";
import { format } from "date-fns";
import axios from "axios";

// --- Interface Header (Wajib untuk Resize) ---
interface DataTableHeader {
  title: string;
  key: string;
  width?: number;
  fixed?: boolean;
  align?: "start" | "center" | "end";
  minWidth?: string | number;
  maxWidth?: string | number;
  sortable?: boolean;
}

// --- Tipe Data ---
interface PiutangItem {
  kode: string;
  nama: string;
  alamat: string;
  kota: string;
  nominalNota: number;
  terbayar: number;
  sisaPiutang: number;
  status: "Aktif" | "Pasif";
  [key: string]: string | number;
}

interface ColumnFilter {
  type: "simple" | "multi" | "custom";
  values?: (string | number)[];
  operator?: string;
  value?: string | number;
}

type FilterValue = string | number;

// --- Inisialisasi & State ---
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "52";

const masterData = ref<PiutangItem[]>([]);
const loading = ref(true);
const cabangList = ref<{ kode: string; nama: string }[]>([]);
const dialogs = reactive({ customerSearch: false, detailModal: false });
const selected = ref<PiutangItem[]>([]);
const quickSearch = ref("");

const filters = reactive({
  cabang: authStore.user?.cabang === "KDC" ? "ALL" : authStore.user?.cabang || "",
  customerKode: "",
  customerNama: "",
});

const columnFilters = ref<Record<string, ColumnFilter>>({});
const customFilterDialog = ref(false);
const customFilter = reactive({
  key: "",
  operator: "=",
  value: "",
});

// --- Computed Properties ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed<PiutangItem | null>(() =>
  isSingleSelected.value ? selected.value[0] : null
);
const canView = computed(() => authStore.can(MENU_ID, "view"));
const canViewDetail = computed(() => authStore.can(MENU_ID, "view"));

const activeFilterCount = computed(() => {
  let count = Object.keys(columnFilters.value).length;
  if (quickSearch.value.trim()) count += 1;
  if (filters.customerKode) count += 1;
  return count;
});

const filteredMasterData = computed(() => {
  let data = [...masterData.value];

  const keyword = quickSearch.value.trim().toLowerCase();
  if (keyword) {
    data = data.filter(
      (r) =>
        String(r.kode || "")
          .toLowerCase()
          .includes(keyword) ||
        String(r.nama || "")
          .toLowerCase()
          .includes(keyword) ||
        String(r.alamat || "")
          .toLowerCase()
          .includes(keyword) ||
        String(r.kota || "")
          .toLowerCase()
          .includes(keyword)
    );
  }

  for (const key in columnFilters.value) {
    const filter = columnFilters.value[key];

    if (filter.type === "multi" && filter.values) {
      data = data.filter((r) => filter.values!.includes(r[key]));
      continue;
    }

    if (filter.type === "custom" && filter.operator) {
      const t = String(filter.value);

      data = data.filter((row) => {
        const val = row[key];
        if (val == null) return false;
        const v = String(val);

        switch (filter.operator) {
          case "=":
            return v == t;
          case "!=":
            return v != t;
          case ">":
            return Number(v) > Number(t);
          case ">=":
            return Number(v) >= Number(t);
          case "<":
            return Number(v) < Number(t);
          case "<=":
            return Number(v) <= Number(t);
          case "contains":
            return v.toLowerCase().includes(t.toLowerCase());
          case "starts":
            return v.toLowerCase().startsWith(t.toLowerCase());
          case "ends":
            return v.toLowerCase().endsWith(t.toLowerCase());
        }
      });
    }
  }

  return data;
});

const summary = computed(() => {
  let totalNota = 0;
  let totalTerbayar = 0;
  let totalSisa = 0;
  let pasifCount = 0;

  for (const row of filteredMasterData.value) {
    totalNota += Number(row.nominalNota) || 0;
    totalTerbayar += Number(row.terbayar) || 0;
    totalSisa += Number(row.sisaPiutang) || 0;
    if (row.status === "Pasif") pasifCount += 1;
  }

  return {
    totalCustomer: filteredMasterData.value.length,
    totalNota,
    totalTerbayar,
    totalSisa,
    pasifCount,
  };
});

// --- Header Definisi (Ref & Width Angka) ---
const headers = ref<DataTableHeader[]>([
  { title: "Kode", key: "kode", width: 115, fixed: true },
  { title: "Nama Customer", key: "nama", width: 240 },
  { title: "Alamat", key: "alamat", width: 280 },
  { title: "Kota", key: "kota", width: 140 },
  { title: "Nominal Nota", key: "nominalNota", align: "end", width: 130 },
  { title: "Terbayar", key: "terbayar", align: "end", width: 130 },
  { title: "Sisa Piutang", key: "sisaPiutang", align: "end", width: 130 },
  { title: "Status", key: "status", align: "center", width: 95 },
]);

const customFilterLabel = computed(() => {
  const found = headers.value.find((h) => h.key === customFilter.key);
  return found?.title || customFilter.key;
});

// --- Logic Resize Column ---
const resizingColumn = ref<DataTableHeader | null>(null);
const startX = ref(0);
const startWidth = ref(0);

const onResizeStart = (e: MouseEvent, column: DataTableHeader) => {
  e.preventDefault();
  e.stopPropagation();
  resizingColumn.value = column;
  startX.value = e.pageX;
  startWidth.value = typeof column.width === "number" ? column.width : 100;
  document.addEventListener("mousemove", onResizeMove);
  document.addEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "col-resize";
};

const onResizeMove = (e: MouseEvent) => {
  if (!resizingColumn.value) return;
  const diff = e.pageX - startX.value;
  resizingColumn.value.width = Math.max(50, startWidth.value + diff);
};

const onResizeEnd = () => {
  resizingColumn.value = null;
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "";
};

// --- Logic Selected Row ---
const handleRowClick = (_event: Event, { item }: { item: PiutangItem }) => {
  selected.value = [item];
};

const handleRowDblClick = (_event: Event, { item }: { item: PiutangItem }) => {
  selected.value = [item];
  handleViewDetails();
};

// --- Logic Filters ---
const uniqueValues = (key: string) => {
  const set = new Set(
    masterData.value.map((r) => r[key]).filter((v) => v !== null && v !== undefined && v !== "")
  );
  return Array.from(set).sort();
};

const filterType = (key: string) => {
  if (!columnFilters.value[key]) return "";
  const f = columnFilters.value[key];
  if (f.type === "multi") return "multi";
  if (f.type === "custom") return "custom";
  return "simple";
};

const isFilterActive = (key: string) => Boolean(columnFilters.value[key]);

const clearColumnFilter = (key: string) => {
  delete columnFilters.value[key];
};

const toggleMultiSelectValue = (key: string, value: FilterValue) => {
  const f = columnFilters.value[key];

  if (!f || f.type !== "multi") {
    columnFilters.value[key] = { type: "multi", values: [value] };
    return;
  }

  const arr = f.values || [];

  if (arr.includes(value)) {
    f.values = arr.filter((v) => v !== value);
    if (f.values.length === 0) delete columnFilters.value[key];
  } else {
    f.values = [...arr, value];
  }
};

const openCustomFilter = (key: string) => {
  customFilter.key = key;
  customFilter.operator = "=";
  customFilter.value = "";
  customFilterDialog.value = true;
};

const applyCustomFilter = () => {
  columnFilters.value[customFilter.key] = {
    type: "custom",
    operator: customFilter.operator,
    value: customFilter.value,
  };
  customFilterDialog.value = false;
};

const resetAllFilters = () => {
  columnFilters.value = {};
  quickSearch.value = "";
  selected.value = [];
  filters.customerKode = "";
  filters.customerNama = "";
  fetchMasterData();
};

const formatFilterValue = (key: string, val: string | number | undefined | null): string => {
  if (["tanggal", "tempo", "dateModified"].includes(key)) {
    if (!val) return "-";
    if (typeof val === "string" || typeof val === "number") {
      try {
        return format(new Date(val), "dd/MM/yyyy");
      } catch {
        return String(val);
      }
    }
  }
  return String(val ?? "-");
};

// --- Methods ---
const getRowTextColor = (item: PiutangItem) => {
  if (item.status === "Pasif") return "text-red font-weight-semibold";
  return "";
};

const fetchCabangList = async () => {
  try {
    const response = await api.get("/kartu-piutang/lookup/cabang");
    cabangList.value = response.data;
  } catch (error: unknown) {
    let msg = "Gagal memuat daftar cabang.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  }
};

const fetchMasterData = async () => {
  loading.value = true;
  selected.value = [];
  try {
    const response = await api.get("/kartu-piutang", { params: filters });
    masterData.value = response.data;
  } catch (err) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal mengambil data.");
  } finally {
    loading.value = false;
  }
};

const onCustomerSelected = (customer: { kode: string; nama: string }) => {
  filters.customerKode = customer.kode;
  filters.customerNama = customer.nama;
  dialogs.customerSearch = false;
};

const clearCustomerFilter = () => {
  filters.customerKode = "";
  filters.customerNama = "";
};

const handleViewDetails = () => {
  if (!canViewDetail.value) {
    toast.error("Anda tidak memiliki izin untuk melihat detail.");
    return;
  }
  if (isSingleSelected.value) {
    dialogs.detailModal = true;
  }
};

// --- Lifecycle & Watchers ---
onMounted(async () => {
  if (!canView.value) {
    loading.value = false;
    toast.error("Anda tidak memiliki izin untuk melihat halaman ini.");
    masterData.value = [];
    return;
  }
  await fetchCabangList();
});

watch(
  filters,
  () => {
    if (!canView.value) {
      loading.value = false;
      masterData.value = [];
      return;
    }
    fetchMasterData();
  },
  { deep: true, immediate: true }
);
</script>

<template>
  <PageLayout title="Browse Kartu Piutang" icon="mdi-account-cash-outline" desktop-mode>
    <template #header-actions>
      <v-btn
        size="small"
        prepend-icon="mdi-refresh"
        class="btn-header-action"
        :loading="loading"
        @click="fetchMasterData"
      >
        Refresh
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-file-document-outline"
        class="btn-primary-red"
        :disabled="!isSingleSelected || !canViewDetail"
        @click="handleViewDetails"
      >
        Lihat Detail
      </v-btn>
    </template>

    <div v-if="!canView && !loading" class="state-container pa-4 text-center">
      <v-icon size="64" color="red-darken-4" class="mb-3">mdi-lock-outline</v-icon>
      <h3 class="text-h6 font-weight-bold">Akses Ditolak</h3>
      <p class="text-body-2 text-medium-emphasis">
        Anda tidak memiliki izin untuk melihat halaman ini.
      </p>
    </div>

    <div v-else class="browse-content">
      <!-- Filter Bar -->
      <div class="filter-section">
        <div class="filter-group">
          <span class="filter-label">Cabang</span>
          <v-select
            v-model="filters.cabang"
            :items="cabangList"
            item-title="nama"
            item-value="kode"
            density="compact"
            hide-details
            variant="outlined"
            class="filter-field field-cabang"
          />
        </div>

        <div class="filter-group ms-2">
          <span class="filter-label">Customer</span>
          <v-text-field
            v-model="filters.customerKode"
            placeholder="Semua Customer"
            density="compact"
            hide-details
            variant="outlined"
            class="filter-field font-mono-input field-customer-kode"
            prepend-inner-icon="mdi-magnify"
            readonly
            clearable
            @click="dialogs.customerSearch = true"
            @click:clear="clearCustomerFilter"
          />
          <v-text-field
            v-if="filters.customerNama"
            :model-value="filters.customerNama"
            readonly
            variant="outlined"
            density="compact"
            hide-details
            class="filter-field field-readonly field-customer-nama"
          />
        </div>

        <v-text-field
          v-model="quickSearch"
          placeholder="Cari kode, nama, alamat, atau kota..."
          prepend-inner-icon="mdi-magnify"
          density="compact"
          hide-details
          variant="outlined"
          clearable
          class="filter-field search-field"
        />

        <v-spacer />

        <v-btn
          size="small"
          prepend-icon="mdi-filter-off-outline"
          class="btn-reset"
          @click="resetAllFilters"
        >
          Reset
          <span v-if="activeFilterCount > 0" class="filter-badge">{{ activeFilterCount }}</span>
        </v-btn>
      </div>

      <!-- Summary Strip -->
      <div class="summary-strip">
        <div class="summary-item">
          <span class="summary-label">Customer</span>
          <span class="summary-value tabular-num">
            {{ summary.totalCustomer.toLocaleString("id-ID") }}
            <span v-if="summary.pasifCount > 0" class="pasif-note">
              ({{ summary.pasifCount }} pasif)
            </span>
          </span>
        </div>
        <div class="summary-divider" />
        <div class="summary-item">
          <span class="summary-label">Total Nota</span>
          <span class="summary-value tabular-num">
            {{ formatRupiah(summary.totalNota) }}
          </span>
        </div>
        <div class="summary-divider" />
        <div class="summary-item">
          <span class="summary-label">Terbayar</span>
          <span class="summary-value tabular-num text-green-darken-3">
            {{ formatRupiah(summary.totalTerbayar) }}
          </span>
        </div>
        <div class="summary-divider" />
        <div class="summary-item">
          <span class="summary-label">Total Sisa Piutang</span>
          <span class="summary-value summary-value-highlight tabular-num">
            {{ formatRupiah(summary.totalSisa) }}
          </span>
        </div>
      </div>

      <!-- Table Container -->
      <div class="table-container">
        <AppDataTable
          v-model="selected"
          :headers="headers"
          :items="filteredMasterData"
          :loading="loading"
          item-value="kode"
          density="compact"
          class="desktop-table kaosan-table"
          fixed-header
          show-select
          return-object
          single-select
          @click:row="handleRowClick"
          @dblclick:row="handleRowDblClick"
        >
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <template v-for="header in columns" :key="header.key">
                <th
                  v-if="header.key === 'data-table-select'"
                  class="resizable-header select-col text-center"
                ></th>
                <th
                  v-else
                  :style="{
                    width: header.width + 'px',
                    minWidth: header.width + 'px',
                    maxWidth: header.width + 'px',
                  }"
                  class="resizable-header"
                  :class="{
                    'text-center': header.align === 'center',
                    'text-end': header.align === 'end',
                  }"
                  @click="toggleSort(header)"
                >
                  <div class="header-content">
                    <span class="text-truncate">{{ header.title }}</span>

                    <v-icon v-if="isSorted(header)" size="12" class="ms-1">
                      {{ getSortIcon(header) }}
                    </v-icon>

                    <v-menu location="bottom start" :close-on-content-click="false">
                      <template #activator="{ props }">
                        <v-icon
                          size="14"
                          v-bind="props"
                          class="ms-1 filter-icon"
                          :class="{ 'filter-icon-active': isFilterActive(header.key) }"
                          :icon="
                            filterType(header.key) === 'custom'
                              ? 'mdi-filter-cog'
                              : filterType(header.key) === 'multi'
                              ? 'mdi-filter-multiple'
                              : 'mdi-filter-variant'
                          "
                          @click.stop
                        />
                      </template>

                      <v-list class="filter-menu">
                        <v-list-item @click="clearColumnFilter(header.key)">
                          <v-list-item-title class="font-weight-semibold">
                            (Select All)
                          </v-list-item-title>
                        </v-list-item>

                        <v-divider />

                        <div class="filter-menu-scroll">
                          <v-list-item
                            v-for="value in uniqueValues(header.key)"
                            :key="value"
                            @click.stop="toggleMultiSelectValue(header.key, value)"
                          >
                            <template #prepend>
                              <v-checkbox-btn
                                :model-value="
                                  columnFilters[header.key]?.type === 'multi' &&
                                  columnFilters[header.key]?.values?.includes(value)
                                "
                                density="compact"
                                color="red-darken-4"
                                @click.stop="toggleMultiSelectValue(header.key, value)"
                              />
                            </template>

                            <v-list-item-title>
                              {{ formatFilterValue(header.key, value) }}
                            </v-list-item-title>
                          </v-list-item>
                        </div>

                        <v-divider />

                        <v-list-item @click="openCustomFilter(header.key)">
                          <v-list-item-title class="custom-filter-item">
                            (Custom Filter…)
                          </v-list-item-title>
                        </v-list-item>
                      </v-list>
                    </v-menu>
                  </div>

                  <div
                    class="resizer"
                    @mousedown.stop="onResizeStart($event, header)"
                    @click.stop
                  />
                </th>
              </template>
            </tr>
          </template>

          <template v-for="header in headers" #[`item.${header.key}`]="{ item }" :key="header.key">
            <td
              :class="[
                getRowTextColor(item),
                {
                  'text-end tabular-num': ['nominalNota', 'terbayar', 'sisaPiutang'].includes(
                    header.key
                  ),
                  'text-center': header.key === 'status',
                  'font-mono-cell': header.key === 'kode',
                  'font-weight-bold': header.key === 'sisaPiutang' && Number(item.sisaPiutang) > 0,
                },
              ]"
            >
              <template v-if="['nominalNota', 'terbayar', 'sisaPiutang'].includes(header.key)">
                {{ formatRupiah(item[header.key]) }}
              </template>
              <template v-else-if="header.key === 'status'">
                <span
                  class="status-pill"
                  :class="item.status === 'Aktif' ? 'pill-aktif' : 'pill-pasif'"
                >
                  {{ item.status }}
                </span>
              </template>
              <template v-else>
                {{ item[header.key] }}
              </template>
            </td>
          </template>

          <template #no-data>
            <div class="pa-8 text-center text-medium-emphasis">
              <v-icon size="36" color="grey-lighten-1" class="mb-2"
                >mdi-database-search-outline</v-icon
              >
              <div class="text-body-2">Tidak ada data kartu piutang yang sesuai filter.</div>
            </div>
          </template>
        </AppDataTable>
      </div>

      <!-- Footer Info Bar -->
      <div class="footer-info-bar">
        <span>
          Menampilkan <strong>{{ filteredMasterData.length }}</strong> dari
          <strong>{{ masterData.length }}</strong> customer
        </span>
        <span v-if="selectedRow" class="selected-hint">
          Dipilih: <strong>{{ selectedRow.kode }}</strong> — {{ selectedRow.nama }}
          <span class="text-medium-emphasis ms-1">(double-click untuk detail)</span>
        </span>
        <span v-else class="text-medium-emphasis">
          Pilih baris lalu klik Lihat Detail atau double-click baris
        </span>
      </div>
    </div>

    <CustomerSearchModal
      v-if="dialogs.customerSearch"
      :gudang="filters.cabang === 'ALL' ? authStore.user?.cabang || '' : filters.cabang"
      @close="dialogs.customerSearch = false"
      @customer-selected="onCustomerSelected"
    />
    <KartuPiutangDetailModal
      v-if="dialogs.detailModal && selectedRow"
      :customer-kode="selectedRow.kode"
      :cabang="filters.cabang"
      @close="dialogs.detailModal = false"
    />

    <!-- Custom Filter Dialog -->
    <v-dialog v-model="customFilterDialog" max-width="360px">
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="dialog-header">
          <div class="d-flex align-center ga-2">
            <v-icon size="16" color="white">mdi-filter-cog-outline</v-icon>
            <span>Filter Kustom — {{ customFilterLabel }}</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="customFilterDialog = false"
          />
        </div>

        <v-card-text class="pa-4 d-flex flex-column ga-3">
          <v-select
            v-model="customFilter.operator"
            :items="[
              { title: '= (sama dengan)', value: '=' },
              { title: '≠ (tidak sama)', value: '!=' },
              { title: '> (lebih besar)', value: '>' },
              { title: '≥ (lebih besar sama)', value: '>=' },
              { title: '< (lebih kecil)', value: '<' },
              { title: '≤ (lebih kecil sama)', value: '<=' },
              { title: 'contains (mengandung)', value: 'contains' },
              { title: 'starts with (diawali)', value: 'starts' },
              { title: 'ends with (diakhiri)', value: 'ends' },
            ]"
            label="Operator"
            variant="outlined"
            density="compact"
            hide-details
            class="filter-field"
          />

          <v-text-field
            v-model="customFilter.value"
            label="Nilai"
            variant="outlined"
            density="compact"
            hide-details
            autofocus
            class="filter-field"
            @keydown.enter="applyCustomFilter"
          />
        </v-card-text>

        <v-card-actions class="pa-3 dialog-actions">
          <v-spacer />
          <v-btn size="small" class="btn-header-action" @click="customFilterDialog = false">
            Batal
          </v-btn>
          <v-btn size="small" class="btn-primary-red" @click="applyCustomFilter">Terapkan</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* ==========================================================================
   TEMA MERAH KAOSAN (#B71C1C)
   ========================================================================== */

.browse-content,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
  background-color: rgba(183, 28, 28, 0.02);
}

/* Header Action Buttons */
.btn-primary-red {
  background: linear-gradient(180deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-header-action:hover {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

/* Filter Bar */
/* Filter Bar — override CSS global */
.filter-section {
  flex-shrink: 0;
  padding: 6px 12px !important;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 8px !important;
  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(183, 28, 28, 0.14);
  overflow-x: auto;
}

.filter-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}

.filter-label {
  font-size: 11px;
  font-weight: 700;
  color: #b71c1c;
  white-space: nowrap;
}

/* Override lebar minimum input agar tidak menyusut */
.filter-section :deep(.field-cabang) {
  width: 170px !important;
  min-width: 170px !important;
  flex: 0 0 170px !important;
}

.filter-section :deep(.field-customer-kode) {
  width: 165px !important;
  min-width: 165px !important;
  flex: 0 0 165px !important;
}

.filter-section :deep(.field-customer-nama) {
  width: 210px !important;
  min-width: 210px !important;
  flex: 0 0 210px !important;
}

.filter-section :deep(.search-field) {
  width: 270px !important;
  min-width: 220px !important;
  flex: 0 0 270px !important;
  margin-left: 8px;
}

.filter-section :deep(.v-input__control),
.filter-section :deep(.v-field) {
  width: 100% !important;
}

/* Override .filter-section .v-btn (28x28) dari CSS global */
.filter-section .v-btn.btn-reset {
  width: auto !important;
  min-width: auto !important;
  height: 28px !important;
  padding: 0 12px !important;
  flex: 0 0 auto !important;
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
}

.filter-section .v-btn.btn-reset:hover {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

.filter-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  margin-left: 5px;
  border-radius: 999px;
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 9.5px;
  font-weight: 700;
}

/* Summary Strip */
.summary-strip {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
  padding: 7px 14px;
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.04) 0%, rgba(183, 28, 28, 0.02) 100%);
  border-bottom: 1px solid rgba(183, 28, 28, 0.16);
}

.summary-item {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.summary-label {
  font-size: 9.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.summary-value {
  font-size: 12.5px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
}

.summary-value-highlight {
  color: #b71c1c;
  font-size: 13.5px;
  font-weight: 800;
}

.pasif-note {
  font-size: 10.5px;
  font-weight: 600;
  color: #c62828;
  margin-left: 3px;
}

.summary-divider {
  width: 1px;
  height: 24px;
  background-color: rgba(183, 28, 28, 0.18);
}

/* Table Container */
.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: rgb(var(--v-theme-surface));
}

.desktop-table {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.desktop-table :deep(.v-table__wrapper) {
  flex-grow: 1;
  height: 100% !important;
  overflow: auto !important;
}

.desktop-table :deep(table) {
  border-collapse: separate !important;
  border-spacing: 0 !important;
  width: max-content;
  min-width: 100%;
}

/* Header Resize */
.resizable-header {
  position: relative;
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 10.5px !important;
  letter-spacing: 0.03em;
  height: 36px !important;
  border-bottom: 2px solid #8e0000 !important;
  border-right: 1px solid rgba(255, 255, 255, 0.16) !important;
  padding: 0 8px !important;
  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  cursor: pointer;
}

.select-col {
  width: 42px;
  min-width: 42px;
  max-width: 42px;
  cursor: default;
}

.header-content {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
}

.resizable-header.text-center .header-content {
  justify-content: center;
}

.resizable-header.text-end .header-content {
  justify-content: flex-end;
}

.filter-icon {
  opacity: 0.65;
  transition: opacity 0.15s ease;
}

.filter-icon:hover,
.filter-icon-active {
  opacity: 1;
  color: #ffeb3b !important;
}

.resizer {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 5px;
  cursor: col-resize;
  z-index: 10;
}

.resizer:hover,
.resizable-header:hover .resizer {
  border-right: 2px solid rgba(255, 255, 255, 0.7);
}

/* Body Rows */
.kaosan-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 32px !important;
  padding: 0 8px !important;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.07) !important;
  border-right: 1px solid rgba(var(--v-theme-on-surface), 0.06) !important;
  white-space: nowrap;
}

.kaosan-table :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.04) !important;
  cursor: pointer;
}

.font-mono-cell {
  font-family: var(--font-mono);
  font-weight: 600;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

/* Pewarnaan Baris (menggunakan getRowTextColor) */
:deep(td.text-red) {
  color: #c62828 !important;
}

/* Status Pill */
.status-pill {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.pill-aktif {
  background-color: #e8f5e9;
  color: #2e7d32;
  border: 1px solid rgba(46, 125, 50, 0.25);
}

.pill-pasif {
  background-color: #ffebee;
  color: #c62828;
  border: 1px solid rgba(198, 40, 40, 0.25);
}

/* Footer Info Bar */
.footer-info-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 12px;
  font-size: 11px;
  background-color: rgb(var(--v-theme-surface));
  border-top: 1px solid rgba(183, 28, 28, 0.14);
}

.selected-hint {
  color: #b71c1c;
}

/* Filter Menu */
.filter-menu {
  padding: 4px 0 !important;
  font-size: 11px !important;
  min-width: 180px;
}

.filter-menu-scroll {
  max-height: 240px;
  overflow-y: auto;
}

.filter-menu .v-list-item {
  min-height: 26px !important;
  padding: 2px 10px !important;
}

.filter-menu .v-list-item-title {
  font-size: 11px !important;
}

.filter-menu .v-list-item:hover {
  background-color: rgba(183, 28, 28, 0.08) !important;
}

.custom-filter-item {
  font-weight: 700;
  font-size: 11px;
  color: #b71c1c;
}

/* Dialog */
.dialog-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
}

.dialog-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}

.state-container {
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-direction: column;
}
</style>
