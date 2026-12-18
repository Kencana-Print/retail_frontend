<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import api from "@/services/api";
import { format, parseISO, isBefore, startOfDay } from "date-fns";
import * as XLSX from "xlsx";
import { useToast } from "vue-toastification";

const toast = useToast();

interface Invoice {
  nomor: string;
  tanggal: string;
  invoice: string;
  top: number;
  jatuhTempo: string;
  nominal: number;
  terbayar: number;
  sisa: number;
}
interface Payment {
  no: number;
  tanggal: string;
  uraian: string;
  debet: number;
  kredit: number;
  keterangan: string;
}

const props = defineProps({
  customerKode: { type: String, required: true },
  cabang: { type: String, required: true },
});

const emit = defineEmits(["close"]);

const invoices = ref<Invoice[]>([]);
const payments = ref<Payment[]>([]);
const selectedInvoice = ref<Invoice[]>([]);
const loadingInvoices = ref(true);
const loadingPayments = ref(false);

const invoiceHeaders = [
  { title: "No.", key: "no", align: "center" as const, width: 52, sortable: false },
  { title: "Tanggal", key: "tanggal", align: "center" as const, width: 100 },
  { title: "Invoice", key: "invoice", width: 165 },
  { title: "TOP", key: "top", align: "center" as const, width: 65 },
  { title: "Jatuh Tempo", key: "jatuhTempo", align: "center" as const, width: 105 },
  { title: "Nominal", key: "nominal", align: "end" as const, width: 120 },
  { title: "Terbayar", key: "terbayar", align: "end" as const, width: 120 },
  { title: "Sisa", key: "sisa", align: "end" as const, width: 120 },
];

const paymentHeaders = [
  { title: "No.", key: "no", align: "center" as const, width: 52, sortable: false },
  { title: "Tanggal", key: "tanggal", align: "center" as const, width: 100 },
  { title: "Uraian", key: "uraian", width: 220 },
  { title: "Debet", key: "debet", align: "end" as const, width: 120 },
  { title: "Kredit", key: "kredit", align: "end" as const, width: 120 },
  { title: "Keterangan", key: "keterangan" },
];

const formatRupiah = (value: number) => new Intl.NumberFormat("id-ID").format(value || 0);

const formatDate = (value?: string | null) => {
  if (!value) return "-";
  try {
    return format(parseISO(value), "dd/MM/yyyy");
  } catch {
    return "-";
  }
};

const isOverdue = (item: Invoice) => {
  if (Number(item.sisa) <= 0 || !item.jatuhTempo) return false;
  try {
    return isBefore(parseISO(item.jatuhTempo), startOfDay(new Date()));
  } catch {
    return false;
  }
};

const getRowTextColor = (item: Invoice) => {
  if (isOverdue(item)) return "text-overdue";
  return "";
};

const activeInvoice = computed<Invoice | null>(() =>
  selectedInvoice.value.length > 0 ? selectedInvoice.value[0] : null
);

const invoiceSummary = computed(() => {
  let totalNominal = 0;
  let totalTerbayar = 0;
  let totalSisa = 0;
  let overdueCount = 0;

  for (const inv of invoices.value) {
    totalNominal += Number(inv.nominal) || 0;
    totalTerbayar += Number(inv.terbayar) || 0;
    totalSisa += Number(inv.sisa) || 0;
    if (isOverdue(inv)) overdueCount += 1;
  }

  return {
    count: invoices.value.length,
    totalNominal,
    totalTerbayar,
    totalSisa,
    overdueCount,
  };
});

const paymentSummary = computed(() => {
  let totalDebet = 0;
  let totalKredit = 0;

  for (const p of payments.value) {
    totalDebet += Number(p.debet) || 0;
    totalKredit += Number(p.kredit) || 0;
  }

  return { totalDebet, totalKredit };
});

const handleInvoiceRowClick = (_event: Event, { item }: { item: Invoice }) => {
  selectedInvoice.value = [item];
};

const fetchInvoices = async () => {
  loadingInvoices.value = true;
  try {
    const response = await api.get(`/kartu-piutang/invoices/${props.customerKode}`, {
      params: { cabang: props.cabang },
    });
    invoices.value = response.data;
    if (invoices.value.length > 0 && selectedInvoice.value.length === 0) {
      selectedInvoice.value = [invoices.value[0]];
    }
  } catch {
    toast.error("Gagal memuat daftar invoice.");
  } finally {
    loadingInvoices.value = false;
  }
};

const fetchPayments = async (piutangHeaderNomor: string) => {
  loadingPayments.value = true;
  payments.value = [];
  try {
    const response = await api.get(`/kartu-piutang/payment-details/${piutangHeaderNomor}`);
    payments.value = response.data;
  } catch {
    toast.error("Gagal memuat detail pembayaran.");
  } finally {
    loadingPayments.value = false;
  }
};

const exportExcel = () => {
  if (invoices.value.length === 0) {
    toast.warning("Tidak ada data invoice untuk diekspor.");
    return;
  }

  toast.info("Menyiapkan file Excel...");

  try {
    const workbook = XLSX.utils.book_new();

    // 1. Data Invoice
    const dataInvoice = invoices.value.map((inv, index) => ({
      No: index + 1,
      Tanggal: formatDate(inv.tanggal),
      Invoice: inv.invoice,
      "TOP (Hari)": inv.top,
      "Jatuh Tempo": formatDate(inv.jatuhTempo),
      Nominal: Number(inv.nominal) || 0,
      Terbayar: Number(inv.terbayar) || 0,
      "Sisa Piutang": Number(inv.sisa) || 0,
    }));
    const wsInvoice = XLSX.utils.json_to_sheet(dataInvoice);

    wsInvoice["!cols"] = [
      { wch: 5 },
      { wch: 12 },
      { wch: 20 },
      { wch: 10 },
      { wch: 12 },
      { wch: 15 },
      { wch: 15 },
      { wch: 15 },
    ];
    XLSX.utils.book_append_sheet(workbook, wsInvoice, "Daftar Invoice");

    // 2. Data Payment (Hanya diexport jika ada yang dipilih/ditampilkan)
    if (payments.value.length > 0) {
      const dataPayment = payments.value.map((pay, index) => ({
        No: index + 1,
        Tanggal: formatDate(pay.tanggal),
        Uraian: pay.uraian,
        Debet: Number(pay.debet) || 0,
        Kredit: Number(pay.kredit) || 0,
        Keterangan: pay.keterangan || "-",
      }));
      const wsPayment = XLSX.utils.json_to_sheet(dataPayment);

      wsPayment["!cols"] = [
        { wch: 5 },
        { wch: 12 },
        { wch: 30 },
        { wch: 15 },
        { wch: 15 },
        { wch: 40 },
      ];
      XLSX.utils.book_append_sheet(workbook, wsPayment, "Detail Pembayaran");
    }

    const fileName = `Detail_Piutang_${props.customerKode}_${format(
      new Date(),
      "yyyyMMdd_HHmmss"
    )}.xlsx`;
    XLSX.writeFile(workbook, fileName);
    toast.success("Berhasil mengekspor data!");
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengekspor data.");
  }
};

onMounted(fetchInvoices);

watch(selectedInvoice, (newSelection) => {
  if (newSelection && newSelection.length > 0) {
    fetchPayments(newSelection[0].nomor);
  } else {
    payments.value = [];
  }
});
</script>

<template>
  <v-dialog :model-value="true" @update:modelValue="emit('close')" max-width="1180px" persistent>
    <v-card class="detail-dialog-card d-flex flex-column rounded-lg overflow-hidden">
      <!-- Header Modal -->
      <div class="detail-modal-header">
        <div class="header-icon-circle">
          <v-icon icon="mdi-file-document-outline" size="18" color="white" />
        </div>
        <div class="header-text">
          <div class="header-title">Detail Kartu Piutang</div>
          <div class="header-subtitle">
            Customer <strong class="font-mono">{{ customerKode }}</strong>
            <span class="mx-1">•</span>
            Cabang: <strong>{{ cabang === "ALL" ? "Semua Cabang" : cabang }}</strong>
          </div>
        </div>
        <v-btn
          size="small"
          prepend-icon="mdi-file-excel"
          class="btn-export-excel mr-2"
          :disabled="invoices.length === 0"
          @click="exportExcel"
        >
          Export Excel
        </v-btn>
        <v-btn icon="mdi-close" variant="text" size="small" color="white" @click="emit('close')" />
      </div>

      <!-- Strip Ringkasan -->
      <div class="summary-strip">
        <div class="summary-item">
          <span class="summary-label">Total Invoice</span>
          <span class="summary-value tabular-num">
            {{ invoiceSummary.count }}
            <span v-if="invoiceSummary.overdueCount > 0" class="overdue-note">
              ({{ invoiceSummary.overdueCount }} jatuh tempo)
            </span>
          </span>
        </div>
        <div class="summary-divider" />
        <div class="summary-item">
          <span class="summary-label">Total Nominal</span>
          <span class="summary-value tabular-num">{{
            formatRupiah(invoiceSummary.totalNominal)
          }}</span>
        </div>
        <div class="summary-divider" />
        <div class="summary-item">
          <span class="summary-label">Total Terbayar</span>
          <span class="summary-value tabular-num text-green-darken-3">
            {{ formatRupiah(invoiceSummary.totalTerbayar) }}
          </span>
        </div>
        <div class="summary-divider" />
        <div class="summary-item">
          <span class="summary-label">Total Sisa Piutang</span>
          <span class="summary-value summary-value-highlight tabular-num">
            {{ formatRupiah(invoiceSummary.totalSisa) }}
          </span>
        </div>
      </div>

      <!-- Konten Dua Tabel -->
      <v-card-text class="detail-body pa-3">
        <!-- Panel Atas: Daftar Invoice -->
        <div class="panel-box mb-3">
          <div class="panel-header">
            <div class="d-flex align-center ga-1">
              <v-icon size="14" color="red-darken-4">mdi-receipt-text-outline</v-icon>
              <span>Daftar Invoice</span>
            </div>
            <span class="panel-hint">Klik baris untuk melihat detail pembayaran</span>
          </div>

          <v-data-table
            v-model="selectedInvoice"
            :headers="invoiceHeaders"
            :items="invoices"
            :loading="loadingInvoices"
            class="desktop-table kaosan-table"
            density="compact"
            fixed-header
            height="245px"
            show-select
            single-select
            return-object
            item-value="nomor"
            @click:row="handleInvoiceRowClick"
          >
            <template #[`item.no`]="{ index, item }">
              <span :class="getRowTextColor(item)">{{ index + 1 }}</span>
            </template>
            <template #[`item.tanggal`]="{ item }">
              <span :class="getRowTextColor(item)">{{ formatDate(item.tanggal) }}</span>
            </template>
            <template #[`item.invoice`]="{ item }">
              <span class="font-mono font-weight-semibold" :class="getRowTextColor(item)">
                {{ item.invoice }}
              </span>
            </template>
            <template #[`item.top`]="{ item }">
              <span :class="getRowTextColor(item)">{{ item.top }} hr</span>
            </template>
            <template #[`item.jatuhTempo`]="{ item }">
              <span :class="getRowTextColor(item)">{{ formatDate(item.jatuhTempo) }}</span>
            </template>
            <template #[`item.nominal`]="{ item }">
              <span class="tabular-num" :class="getRowTextColor(item)">
                {{ formatRupiah(item.nominal) }}
              </span>
            </template>
            <template #[`item.terbayar`]="{ item }">
              <span class="tabular-num text-green-darken-3">
                {{ formatRupiah(item.terbayar) }}
              </span>
            </template>
            <template #[`item.sisa`]="{ item }">
              <span
                class="tabular-num"
                :class="[
                  getRowTextColor(item),
                  { 'font-weight-bold text-red-darken-4': Number(item.sisa) > 0 },
                ]"
              >
                {{ formatRupiah(item.sisa) }}
              </span>
            </template>
            <template #no-data>
              <div class="pa-5 text-center text-medium-emphasis text-caption">
                Tidak ada data invoice untuk customer ini.
              </div>
            </template>
          </v-data-table>
        </div>

        <!-- Panel Bawah: Detail Pembayaran -->
        <div class="panel-box">
          <div class="panel-header">
            <div class="d-flex align-center ga-2">
              <div class="d-flex align-center ga-1">
                <v-icon size="14" color="red-darken-4">mdi-cash-check</v-icon>
                <span>Detail Pembayaran</span>
              </div>
              <span v-if="activeInvoice" class="selected-inv-pill font-mono">
                {{ activeInvoice.invoice }}
              </span>
            </div>
            <div v-if="payments.length > 0" class="payment-totals tabular-num">
              <span
                >Debet: <strong>{{ formatRupiah(paymentSummary.totalDebet) }}</strong></span
              >
              <span class="mx-2 text-grey">•</span>
              <span class="text-green-darken-3">
                Kredit: <strong>{{ formatRupiah(paymentSummary.totalKredit) }}</strong>
              </span>
            </div>
          </div>

          <v-data-table
            :headers="paymentHeaders"
            :items="payments"
            :loading="loadingPayments"
            class="desktop-table kaosan-table"
            density="compact"
            fixed-header
            height="190px"
          >
            <template #[`item.no`]="{ index }">
              {{ index + 1 }}
            </template>
            <template #[`item.tanggal`]="{ item }">
              {{ formatDate(item.tanggal) }}
            </template>
            <template #[`item.debet`]="{ item }">
              <span class="tabular-num">{{ formatRupiah(item.debet) }}</span>
            </template>
            <template #[`item.kredit`]="{ item }">
              <span class="tabular-num text-green-darken-3 font-weight-semibold">
                {{ formatRupiah(item.kredit) }}
              </span>
            </template>
            <template #no-data>
              <div class="pa-5 text-center text-medium-emphasis text-caption">
                {{
                  activeInvoice
                    ? "Belum ada riwayat pembayaran pada invoice ini."
                    : "Pilih salah satu invoice di atas untuk melihat detail pembayaran."
                }}
              </div>
            </template>
          </v-data-table>
        </div>
      </v-card-text>

      <!-- Footer -->
      <div class="detail-footer">
        <span class="text-caption text-medium-emphasis">
          Baris merah menandakan invoice melewati tanggal jatuh tempo dan belum lunas.
        </span>
        <v-btn size="small" class="btn-close-footer" @click="emit('close')">Tutup</v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.detail-dialog-card {
  max-height: 88vh;
  background-color: rgb(var(--v-theme-surface));
}

/* Header */
.detail-modal-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px 10px 16px;
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%);
  flex-shrink: 0;
}

.header-icon-circle {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.3);
}

.header-text {
  flex-grow: 1;
  min-width: 0;
}

.header-title {
  color: #ffffff;
  font-size: 14px;
  font-weight: 800;
  line-height: 1.25;
}

.header-subtitle {
  color: rgba(255, 255, 255, 0.85);
  font-size: 11px;
  margin-top: 1px;
}

.btn-export-excel {
  background-color: #2e7d32 !important;
  color: #ffffff !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 28px !important;
  padding: 0 12px !important;
  border: 1px solid rgba(255, 255, 255, 0.25);
}

.btn-export-excel:hover:not(:disabled) {
  background-color: #1b5e20 !important;
}

/* Summary Strip */
.summary-strip {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
  padding: 7px 16px;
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

.overdue-note {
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

/* Body & Panel */
.detail-body {
  overflow-y: auto;
  background-color: rgba(183, 28, 28, 0.02) !important;
}

.panel-box {
  border: 1px solid rgba(183, 28, 28, 0.16);
  border-radius: 6px;
  overflow: hidden;
  background-color: rgb(var(--v-theme-surface));
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: #b71c1c;
  background-color: rgba(183, 28, 28, 0.05);
  border-bottom: 1px solid rgba(183, 28, 28, 0.14);
}

.panel-hint {
  font-size: 10px;
  font-weight: 500;
  text-transform: none;
  letter-spacing: 0;
  color: rgba(var(--v-theme-on-surface), 0.55);
}

.selected-inv-pill {
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
  text-transform: none;
  letter-spacing: 0;
}

.payment-totals {
  font-size: 10.5px;
  font-weight: 500;
  text-transform: none;
  letter-spacing: 0;
  color: rgb(var(--v-theme-on-surface));
}

/* Override Global Table Header CSS */
.kaosan-table {
  border: none !important;
}

.kaosan-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 10.5px !important;
  text-transform: uppercase;
  height: 32px !important;
  padding: 0 8px !important;
  border: 1px solid rgba(255, 255, 255, 0.15) !important;
  border-bottom: 2px solid #8e0000 !important;
  white-space: nowrap;
}

.kaosan-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 30px !important;
  padding: 0 8px !important;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08) !important;
  white-space: nowrap;
}

.kaosan-table :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.05) !important;
  cursor: pointer;
}

.text-overdue {
  color: #c62828 !important;
}

.font-mono {
  font-family: var(--font-mono);
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

/* Footer */
.detail-footer {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background-color: rgb(var(--v-theme-surface));
  border-top: 1px solid rgba(183, 28, 28, 0.14);
}

.btn-close-footer {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  text-transform: none !important;
  border-radius: 6px !important;
  height: 28px !important;
  padding: 0 14px !important;
}

.btn-close-footer:hover {
  background-color: rgba(183, 28, 28, 0.14) !important;
}
</style>
