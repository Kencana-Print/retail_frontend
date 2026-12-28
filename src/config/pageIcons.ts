// Ikon tab per halaman. Nilainya sama dengan ikon kartu menu di views/home/*Index.vue,
// jadi ikon tab = ikon halaman yang sama dilihat user di menu (bukan ikon grup).
// Halaman baru: tambahkan path-nya di sini; kalau belum ada, dipakai tebakan dari nama halaman.
export const PAGE_ICONS: Record<string, string> = {
  "/daftar/cetak-barcode": "mdi-barcode-scan",
  "/daftar/customers": "mdi-account-group-outline",
  "/daftar/members": "mdi-account-heart-outline",
  "/daftar/sales-counters": "mdi-account-tie-outline",
  "/daftar/suppliers": "mdi-truck-delivery-outline",
  "/gudang-dc/master-data": "mdi-database-outline",
  "/gudang-dc/master-data/barang-dc": "mdi-package-variant-closed",
  "/gudang-dc/master-data/admin-katalog": "mdi-image-multiple-outline",
  "/gudang-dc/master-data/barang-external": "mdi-link-variant",
  "/gudang-dc/master-data/jenis-kain": "mdi-texture",
  "/gudang-dc/master-data/lengan": "mdi-tshirt-crew-outline",
  "/gudang-dc/master-data/price-list": "mdi-receipt-text-outline",
  "/gudang-dc/master-data/promo": "mdi-percent-outline",
  "/gudang-dc/master-data/warna-kain": "mdi-palette-outline",
  "/gudang-dc/operasional": "mdi-forklift",
  "/gudang-dc/operasional/ambil-barang": "mdi-package-up",
  "/gudang-dc/operasional/mutasi-antar-gudang": "mdi-swap-horizontal-circle-outline",
  "/gudang-dc/operasional/qc-garmen": "mdi-quality-high",
  "/gudang-dc/operasional/surat-jalan-store": "mdi-truck-delivery-outline",
  "/gudang-dc/operasional/terima-rb": "mdi-package-down",
  "/gudang-dc/operasional/terima-repair": "mdi-tools",
  "/gudang-dc/operasional/terima-stbj": "mdi-inbox-arrow-down",
  "/laporan/analisa": "mdi-chart-timeline-variant",
  "/laporan/analisa/stok-pivot": "mdi-table-large",
  "/laporan/analisa/with-pivot": "mdi-table-pivot",
  "/laporan/lain-lain": "mdi-dots-horizontal",
  "/laporan/lain-lain/list-otorisasi": "mdi-shield-check-outline",
  "/laporan/lain-lain/saldo-kasir": "mdi-cash-register",
  "/laporan/penjualan": "mdi-trending-up",
  "/laporan/penjualan/invoice": "mdi-receipt",
  "/laporan/penjualan/monitoring-achievement": "mdi-trophy-outline",
  "/laporan/penjualan/pareto": "mdi-chart-bar",
  "/laporan/penjualan/sales-vs-target": "mdi-target",
  "/laporan/stok": "mdi-archive-outline",
  "/laporan/stok/dead-stok": "mdi-alert-circle-outline",
  "/laporan/stok/kartu-stok": "mdi-card-text-outline",
  "/laporan/stok/mutasi-stok": "mdi-swap-horizontal",
  "/laporan/stok/real-time": "mdi-package-variant",
  "/laporan/stok/stagnan": "mdi-clock-outline",
  "/piutang/fsk": "mdi-cash-multiple",
  "/piutang/kartu-piutang": "mdi-credit-card-outline",
  "/piutang/potongan": "mdi-tag-minus-outline",
  "/piutang/refund": "mdi-cash-refund",
  "/piutang/setoran-pembayaran": "mdi-bank-transfer",
  "/transaksi/internal": "mdi-office-building-outline",
  "/transaksi/internal/buffer-stok": "mdi-database-outline",
  "/transaksi/internal/klerek": "mdi-clipboard-check-outline",
  "/transaksi/internal/koreksi-stok": "mdi-pencil-outline",
  "/transaksi/internal/minta-barang": "mdi-arrow-up-bold-circle-outline",
  "/transaksi/internal/pengajuan-barcode": "mdi-barcode",
  "/transaksi/internal/retur-dc": "mdi-undo-variant",
  "/transaksi/internal/terima-sj": "mdi-arrow-down-bold-circle-outline",
  "/transaksi/mutasi": "mdi-swap-horizontal",
  "/transaksi/mutasi/in-produksi": "mdi-import",
  "/transaksi/mutasi/out-produksi": "mdi-export",
  "/transaksi/mutasi/stok": "mdi-swap-vertical",
  "/transaksi/mutasi/store-minta": "mdi-clipboard-arrow-down-outline",
  "/transaksi/mutasi/store-kirim": "mdi-send",
  "/transaksi/mutasi/store-terima": "mdi-inbox-arrow-down",
  "/transaksi/penjualan": "mdi-cart-outline",
  "/transaksi/penjualan/dtf/dasbor-dtf": "mdi-view-dashboard-outline",
  "/transaksi/penjualan/dtf/lhk-so-dtf": "mdi-file-chart-outline",
  "/transaksi/penjualan/dtf/lhk-so-dtf-stok": "mdi-chart-box-outline",
  "/transaksi/penjualan/dtf/so-dtf": "mdi-clipboard-list-outline",
  "/transaksi/penjualan/dtf/so-dtf-stok": "mdi-package-variant",
  "/transaksi/penjualan/invoice": "mdi-receipt",
  "/transaksi/penjualan/penawaran": "mdi-handshake-outline",
  "/transaksi/penjualan/pengajuan/pengajuan-harga": "mdi-file-document-plus-outline",
  "/transaksi/penjualan/pengajuan/setting-harga": "mdi-tune-variant",
  "/transaksi/penjualan/proforma": "mdi-receipt-text-outline",
  "/transaksi/penjualan/retur-jual": "mdi-keyboard-return",
  "/transaksi/penjualan/surat-pesanan": "mdi-file-document-edit-outline",
  "/transaksi/stok-opname": "mdi-clipboard-list-outline",
  "/transaksi/stok-opname/cek-selisih": "mdi-scale-balance",
  "/transaksi/stok-opname/hitung-per-lokasi": "mdi-map-marker-multiple-outline",
  "/transaksi/stok-opname/hitung-stok": "mdi-clipboard-edit-outline",
  "/transaksi/stok-opname/hpp-kosong": "mdi-currency-usd-off",
  "/transaksi/stok-opname/proses": "mdi-progress-check",
  "/transaksi/stok-opname/setting-tanggal": "mdi-calendar-edit-outline",
};

const FORM_SEGMENT = /(^|\/)(baru|buat|tambah|new|create|ubah|edit|form|proses|return)(\/|$)/;

// Tebakan dari nama halaman (segmen terakhir sebelum form/parameter), bukan dari nama grup menu.
const NAME_RULES: { test: RegExp; icon: string }[] = [
  { test: /petty-cash|kas|bayar|pelunasan|setoran|piutang|refund/, icon: "mdi-cash-multiple" },
  { test: /peminjaman/, icon: "mdi-hand-extended-outline" },
  { test: /packing|manifest|kirim|terima|surat-jalan|mutasi/, icon: "mdi-truck-delivery-outline" },
  { test: /komplain/, icon: "mdi-message-alert-outline" },
  { test: /dasbor|dashboard/, icon: "mdi-view-dashboard-outline" },
  { test: /opname/, icon: "mdi-clipboard-list-outline" },
  { test: /dtf|bordir/, icon: "mdi-printer-3d-nozzle-outline" },
  { test: /invoice|faktur/, icon: "mdi-receipt-text-outline" },
  { test: /(^|-)so(-|$)|pesanan|penawaran|proforma/, icon: "mdi-file-document-edit-outline" },
  { test: /laporan|report|grafik|pivot|audit/, icon: "mdi-chart-bar" },
  { test: /stok|stock|barang|produk|bahan/, icon: "mdi-package-variant" },
  { test: /user|pengguna/, icon: "mdi-account-cog-outline" },
  { test: /setting|pengaturan/, icon: "mdi-cog-outline" },
];

const DEFAULT_ICON = "mdi-file-outline";

export const pageIconFor = (rawPath: string): string => {
  const path = rawPath.toLowerCase().replace(/\/+$/, "");
  const exact = PAGE_ICONS[path];
  if (exact) return exact;

  const form = FORM_SEGMENT.exec(path);
  const base = form ? path.slice(0, form.index) : path;
  const fromBase = form ? PAGE_ICONS[base] : undefined;
  if (fromBase) return fromBase;

  const slug = base.split("/").filter(Boolean).pop() ?? "";
  return NAME_RULES.find((r) => r.test.test(slug))?.icon ?? DEFAULT_ICON;
};
