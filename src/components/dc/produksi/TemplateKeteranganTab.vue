<script setup lang="ts">
import { ref, reactive, computed, onMounted } from "vue";
import { useToast } from "vue-toastification";
import axios from "axios";
import api from "@/services/api";

// --- TYPES ---
type FieldKey = "JENISKAOS" | "LENGAN" | "JENISKAIN";
type OpKey = "EQ" | "CONTAINS" | "WORD";
type BagianKey = "JUDUL" | "SPEK" | "AKSESORIS" | "PACKING";

interface Kriteria {
  field: FieldKey;
  op: OpKey;
  nilai: string;
}
interface Baris {
  bagian: BagianKey;
  teks: string;
}
interface Template {
  id: number;
  kode: string | null;
  nama: string;
  urut: number;
  aktif: boolean;
  userModified: string | null;
  dateModified: string | null;
  kriteria: Kriteria[];
  baris: Baris[];
}
interface KriteriaForm {
  field: FieldKey;
  op: OpKey;
  nilai: string[];
}
interface TemplateForm {
  id: number | null;
  nama: string;
  aktif: boolean;
  kriteria: KriteriaForm[];
  baris: Record<BagianKey, string[]>;
}
interface Opsi {
  jeniskaos: string[];
  lengan: string[];
  jeniskain: string[];
}
interface TestResult {
  winnerId: number | null;
  matches: { id: number; nama: string; urut: number }[];
  keterangan: string;
}

// --- KONSTANTA ---
const FIELD_LABEL: Record<FieldKey, string> = {
  JENISKAOS: "Jenis Kaos",
  LENGAN: "Lengan",
  JENISKAIN: "Jenis Kain",
};
const OP_LABEL: Record<OpKey, string> = {
  EQ: "sama dengan",
  CONTAINS: "mengandung",
  WORD: "kata utuh",
};
const BAGIAN_LIST: { key: BagianKey; label: string; hint: string }[] = [
  { key: "JUDUL", label: "Judul", hint: "Baris perintah, mis. BUATKAN KAOS …" },
  { key: "SPEK", label: "Spesifikasi & Jahitan", hint: "Ukuran, pola, jahitan, finishing" },
  { key: "AKSESORIS", label: "Aksesoris", hint: "Kancing, label, backyoke, hangtag, dll" },
  { key: "PACKING", label: "Packing", hint: "Baris penutup" },
];
const fieldItems = (Object.keys(FIELD_LABEL) as FieldKey[]).map((k) => ({
  title: FIELD_LABEL[k],
  value: k,
}));
const opItems = (Object.keys(OP_LABEL) as OpKey[]).map((k) => ({
  title: OP_LABEL[k],
  value: k,
}));

const toast = useToast();
// Menu dropdown dirender di overlay terpisah, jadi perlu kelas sendiri agar ikut 11px
const menuProps = { contentClass: "tpl-dialog" };

// --- STATE ---
const isLoading = ref(false);
const isSaving = ref(false);
const templates = ref<Template[]>([]);
const opsi = reactive<Opsi>({ jeniskaos: [], lengan: [], jeniskain: [] });
const search = ref("");

const isFormOpen = ref(false);
const isDeleteOpen = ref(false);
const deleteTarget = ref<Template | null>(null);

const emptyForm = (): TemplateForm => ({
  id: null,
  nama: "",
  aktif: true,
  kriteria: [{ field: "JENISKAIN", op: "CONTAINS", nilai: [] }],
  baris: { JUDUL: [""], SPEK: [""], AKSESORIS: [], PACKING: [] },
});
const form = ref<TemplateForm>(emptyForm());

// Uji barang
const uji = reactive({ jeniskaos: "", lengan: "", jeniskain: "" });
const hasilUji = ref<TestResult | null>(null);
const isTesting = ref(false);

// --- COMPUTED ---
const filtered = computed(() => {
  const q = search.value.trim().toUpperCase();
  if (!q) return templates.value;
  return templates.value.filter(
    (t) =>
      t.nama.toUpperCase().includes(q) || t.kriteria.some((k) => k.nilai.toUpperCase().includes(q))
  );
});

const opsiByField = (f: FieldKey): string[] =>
  f === "JENISKAOS" ? opsi.jeniskaos : f === "LENGAN" ? opsi.lengan : opsi.jeniskain;

const previewTeks = computed(() =>
  BAGIAN_LIST.flatMap((b) => form.value.baris[b.key].map((t) => t.trim()).filter(Boolean)).join(
    "\n"
  )
);

const namaById = (id: number | null) => templates.value.find((t) => t.id === id)?.nama ?? "";

// --- HELPERS ---
const ringkasKriteria = (t: Template) =>
  t.kriteria.map(
    (k) => `${FIELD_LABEL[k.field]} ${OP_LABEL[k.op]} ${k.nilai.split(",").join(" / ")}`
  );

const formatTanggal = (v: string | null) =>
  v ? new Date(v).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }) : "-";

const pesanError = (error: unknown, fallback: string) =>
  axios.isAxiosError(error) ? error.response?.data?.message || fallback : fallback;

// --- LOAD ---
const fetchList = async () => {
  isLoading.value = true;
  try {
    const res = await api.get("/dc-planning/template-ket");
    templates.value = res.data.data as Template[];
  } catch (error: unknown) {
    toast.error(pesanError(error, "Gagal memuat template keterangan."));
  } finally {
    isLoading.value = false;
  }
};

const fetchOpsi = async () => {
  try {
    const res = await api.get("/dc-planning/template-ket/opsi");
    const d = res.data.data as Opsi;
    opsi.jeniskaos = d.jeniskaos;
    opsi.lengan = d.lengan;
    opsi.jeniskain = d.jeniskain;
  } catch (error: unknown) {
    toast.error(pesanError(error, "Gagal memuat pilihan kriteria."));
  }
};

// --- FORM ---
const openCreate = () => {
  form.value = emptyForm();
  isFormOpen.value = true;
};

const openEdit = (t: Template) => {
  const baris: Record<BagianKey, string[]> = {
    JUDUL: [],
    SPEK: [],
    AKSESORIS: [],
    PACKING: [],
  };
  for (const b of t.baris) baris[b.bagian].push(b.teks);
  form.value = {
    id: t.id,
    nama: t.nama,
    aktif: t.aktif,
    kriteria: t.kriteria.map((k) => ({
      field: k.field,
      op: k.op,
      nilai: k.nilai.split(",").filter(Boolean),
    })),
    baris,
  };
  isFormOpen.value = true;
};

const tambahKriteria = () =>
  form.value.kriteria.push({ field: "JENISKAIN", op: "CONTAINS", nilai: [] });
const hapusKriteria = (i: number) => form.value.kriteria.splice(i, 1);
const tambahBaris = (b: BagianKey) => form.value.baris[b].push("");
const hapusBaris = (b: BagianKey, i: number) => form.value.baris[b].splice(i, 1);

const simpan = async () => {
  const f = form.value;
  if (!f.nama.trim()) return toast.warning("Nama template wajib diisi.");
  if (f.kriteria.length === 0 || f.kriteria.some((k) => k.nilai.length === 0))
    return toast.warning("Setiap kriteria harus punya nilai.");

  const payload = {
    nama: f.nama.trim(),
    aktif: f.aktif,
    kriteria: f.kriteria.map((k) => ({ field: k.field, op: k.op, nilai: k.nilai.join(",") })),
    baris: BAGIAN_LIST.flatMap((b) => f.baris[b.key].map((teks) => ({ bagian: b.key, teks }))),
  };

  isSaving.value = true;
  try {
    if (f.id) await api.put(`/dc-planning/template-ket/${f.id}`, payload);
    else await api.post("/dc-planning/template-ket", payload);
    toast.success("Template tersimpan.");
    isFormOpen.value = false;
    await fetchList();
    hasilUji.value = null;
  } catch (error: unknown) {
    toast.error(pesanError(error, "Gagal menyimpan template."));
  } finally {
    isSaving.value = false;
  }
};

// --- URUTAN ---
const geser = async (idx: number, arah: -1 | 1) => {
  const target = idx + arah;
  if (target < 0 || target >= templates.value.length) return;
  const salinan = [...templates.value];
  [salinan[idx], salinan[target]] = [salinan[target], salinan[idx]];
  try {
    await api.put("/dc-planning/template-ket/urut", { ids: salinan.map((t) => t.id) });
    await fetchList();
    hasilUji.value = null;
  } catch (error: unknown) {
    toast.error(pesanError(error, "Gagal menyimpan urutan."));
    await fetchList();
  }
};

// --- HAPUS ---
const konfirmasiHapus = (t: Template) => {
  deleteTarget.value = t;
  isDeleteOpen.value = true;
};
const hapus = async () => {
  if (!deleteTarget.value) return;
  try {
    await api.delete(`/dc-planning/template-ket/${deleteTarget.value.id}`);
    toast.success("Template dihapus.");
    isDeleteOpen.value = false;
    deleteTarget.value = null;
    await fetchList();
    hasilUji.value = null;
  } catch (error: unknown) {
    toast.error(pesanError(error, "Gagal menghapus template."));
  }
};

// --- UJI ---
const jalankanUji = async () => {
  if (!uji.jeniskaos && !uji.lengan && !uji.jeniskain)
    return toast.warning("Isi minimal satu atribut barang.");
  isTesting.value = true;
  try {
    const res = await api.post("/dc-planning/template-ket/test", {
      brg_jeniskaos: uji.jeniskaos,
      brg_lengan: uji.lengan,
      brg_jeniskain: uji.jeniskain,
    });
    hasilUji.value = res.data.data as TestResult;
  } catch (error: unknown) {
    toast.error(pesanError(error, "Gagal menguji."));
  } finally {
    isTesting.value = false;
  }
};

onMounted(() => {
  fetchList();
  fetchOpsi();
});
</script>

<template>
  <div class="tpl-container">
    <!-- ── Uji Barang ───────────────────────────────────────── -->
    <v-card variant="outlined" class="pa-3 mb-3 bg-white">
      <div class="section-title mb-2">UJI BARANG — template mana yang terpakai?</div>
      <v-row dense align="center">
        <v-col cols="12" md="2">
          <v-combobox
            v-model="uji.jeniskaos"
            :items="opsi.jeniskaos"
            label="Jenis Kaos"
            :menu-props="menuProps"
            density="compact"
            variant="outlined"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="12" md="3">
          <v-combobox
            v-model="uji.lengan"
            :items="opsi.lengan"
            :menu-props="menuProps"
            label="Lengan"
            density="compact"
            variant="outlined"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="12" md="4">
          <v-combobox
            v-model="uji.jeniskain"
            :items="opsi.jeniskain"
            label="Jenis Kain"
            :menu-props="menuProps"
            density="compact"
            variant="outlined"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="12" md="3">
          <v-btn
            size="small"
            color="primary"
            variant="flat"
            prepend-icon="mdi-magnify"
            :loading="isTesting"
            @click="jalankanUji"
          >
            Uji
          </v-btn>
        </v-col>
      </v-row>

      <div v-if="hasilUji" class="mt-3">
        <v-alert
          v-if="hasilUji.winnerId === null"
          type="warning"
          variant="tonal"
          density="compact"
          class="text-caption"
        >
          Tidak ada template yang cocok. SO akan memakai teks default.
        </v-alert>
        <template v-else>
          <div class="text-caption mb-1">
            Terpakai: <strong>{{ namaById(hasilUji.winnerId) }}</strong>
          </div>
          <v-alert
            v-if="hasilUji.matches.length > 1"
            type="info"
            variant="tonal"
            density="compact"
            class="text-caption mb-2"
          >
            Template lain juga cocok tapi kalah urutan:
            {{
              hasilUji.matches
                .slice(1)
                .map((m) => m.nama)
                .join(", ")
            }}.
          </v-alert>
          <pre class="preview-box">{{ hasilUji.keterangan }}</pre>
        </template>
      </div>
    </v-card>

    <!-- ── Daftar Template ──────────────────────────────────── -->
    <v-card variant="outlined" class="bg-white">
      <div class="d-flex align-center pa-3 ga-2">
        <v-text-field
          v-model="search"
          placeholder="Cari nama atau kriteria..."
          density="compact"
          variant="outlined"
          hide-details
          clearable
          prepend-inner-icon="mdi-magnify"
          style="max-width: 360px"
        />
        <v-spacer />
        <span class="text-caption text-grey-darken-1">
          Urutan menentukan prioritas: template paling atas yang cocok akan dipakai.
        </span>
        <v-btn
          size="small"
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          @click="openCreate"
        >
          Template Baru
        </v-btn>
      </div>

      <v-progress-linear v-if="isLoading" indeterminate />

      <v-table density="compact" class="tpl-table" fixed-header height="calc(100vh - 430px)">
        <thead>
          <tr>
            <th style="width: 90px">URUTAN</th>
            <th style="width: 220px">NAMA TEMPLATE</th>
            <th>KRITERIA</th>
            <th style="width: 70px" class="text-center">BARIS</th>
            <th style="width: 70px" class="text-center">STATUS</th>
            <th style="width: 150px">DIUBAH</th>
            <th style="width: 110px" class="text-center">AKSI</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in filtered" :key="t.id" :class="{ 'row-nonaktif': !t.aktif }">
            <td>
              <v-btn
                icon="mdi-chevron-up"
                size="x-small"
                variant="text"
                :disabled="!!search || templates[0]?.id === t.id"
                @click="
                  geser(
                    templates.findIndex((x) => x.id === t.id),
                    -1
                  )
                "
              />
              <v-btn
                icon="mdi-chevron-down"
                size="x-small"
                variant="text"
                :disabled="!!search || templates[templates.length - 1]?.id === t.id"
                @click="
                  geser(
                    templates.findIndex((x) => x.id === t.id),
                    1
                  )
                "
              />
            </td>
            <td class="font-weight-bold">{{ t.nama }}</td>
            <td>
              <div v-for="(r, i) in ringkasKriteria(t)" :key="i" class="kriteria-line">
                {{ r }}
              </div>
            </td>
            <td class="text-center">{{ t.baris.length }}</td>
            <td class="text-center">
              <v-chip size="x-small" :color="t.aktif ? 'success' : 'grey'" variant="tonal">
                {{ t.aktif ? "Aktif" : "Nonaktif" }}
              </v-chip>
            </td>
            <td class="text-caption">
              <div>{{ t.userModified || "-" }}</div>
              <div class="text-grey">{{ formatTanggal(t.dateModified) }}</div>
            </td>
            <td class="text-center">
              <v-btn
                icon="mdi-pencil-outline"
                size="x-small"
                variant="text"
                color="primary"
                @click="openEdit(t)"
              />
              <v-btn
                icon="mdi-delete-outline"
                size="x-small"
                variant="text"
                color="error"
                @click="konfirmasiHapus(t)"
              />
            </td>
          </tr>
          <tr v-if="!isLoading && filtered.length === 0">
            <td colspan="7" class="text-center text-grey pa-6">Belum ada template.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <!-- ── Dialog Form ──────────────────────────────────────── -->
    <v-dialog
      v-model="isFormOpen"
      max-width="1000"
      persistent
      scrollable
      content-class="tpl-dialog"
    >
      <v-card>
        <v-toolbar color="primary" density="compact">
          <v-toolbar-title class="font-weight-bold">
            {{ form.id ? "Ubah Template" : "Template Baru" }}
          </v-toolbar-title>
          <v-btn icon="mdi-close" @click="isFormOpen = false" />
        </v-toolbar>

        <v-card-text class="pa-4">
          <v-row dense>
            <v-col cols="12" md="8">
              <v-text-field
                v-model="form.nama"
                label="Nama Template"
                density="compact"
                variant="outlined"
                hide-details
                maxlength="100"
              />
            </v-col>
            <v-col cols="12" md="4" class="d-flex align-center">
              <v-switch
                v-model="form.aktif"
                label="Aktif"
                color="success"
                density="compact"
                hide-details
              />
            </v-col>
          </v-row>

          <!-- Kriteria -->
          <div class="section-title mt-4 mb-1">
            KRITERIA — semua baris harus terpenuhi (DAN); beberapa nilai dalam satu baris berarti
            ATAU
          </div>
          <v-row v-for="(k, i) in form.kriteria" :key="i" dense class="mb-1" align="center">
            <v-col cols="12" md="2">
              <v-select
                v-model="k.field"
                :menu-props="menuProps"
                :items="fieldItems"
                density="compact"
                variant="outlined"
                hide-details
                @update:model-value="k.nilai = []"
              />
            </v-col>
            <v-col cols="12" md="2">
              <v-select
                v-model="k.op"
                :menu-props="menuProps"
                :items="opItems"
                density="compact"
                variant="outlined"
                hide-details
              />
            </v-col>
            <v-col cols="10" md="7">
              <v-combobox
                v-model="k.nilai"
                :items="opsiByField(k.field)"
                multiple
                :menu-props="menuProps"
                chips
                closable-chips
                density="compact"
                variant="outlined"
                hide-details
                label="Nilai (pilih dari master atau ketik sendiri)"
              />
            </v-col>
            <v-col cols="2" md="1" class="text-center">
              <v-btn
                icon="mdi-close"
                size="x-small"
                variant="text"
                color="error"
                :disabled="form.kriteria.length === 1"
                @click="hapusKriteria(i)"
              />
            </v-col>
          </v-row>
          <v-btn
            size="x-small"
            variant="text"
            color="primary"
            prepend-icon="mdi-plus"
            @click="tambahKriteria"
          >
            Tambah Kriteria
          </v-btn>

          <!-- Isi -->
          <v-row dense class="mt-3">
            <v-col cols="12" md="7">
              <div v-for="b in BAGIAN_LIST" :key="b.key" class="mb-3">
                <div class="d-flex align-center">
                  <div class="section-title">{{ b.label.toUpperCase() }}</div>
                  <span class="text-caption text-grey ms-2">{{ b.hint }}</span>
                  <v-spacer />
                  <v-btn
                    size="x-small"
                    variant="text"
                    color="primary"
                    prepend-icon="mdi-plus"
                    @click="tambahBaris(b.key)"
                  >
                    Baris
                  </v-btn>
                </div>
                <div v-for="(_, i) in form.baris[b.key]" :key="i" class="d-flex align-center mb-1">
                  <v-text-field
                    v-model="form.baris[b.key][i]"
                    density="compact"
                    variant="outlined"
                    hide-details
                    maxlength="300"
                  />
                  <v-btn
                    icon="mdi-close"
                    size="x-small"
                    variant="text"
                    color="error"
                    @click="hapusBaris(b.key, i)"
                  />
                </div>
                <div v-if="form.baris[b.key].length === 0" class="text-caption text-grey">
                  Kosong
                </div>
              </div>
            </v-col>

            <v-col cols="12" md="5">
              <div class="section-title mb-1">PRATINJAU KETERANGAN SO</div>
              <pre class="preview-box">{{ previewTeks || "(kosong)" }}</pre>
            </v-col>
          </v-row>
        </v-card-text>

        <v-divider />
        <v-card-actions class="pa-3">
          <v-spacer />
          <v-btn variant="text" size="small" @click="isFormOpen = false">Batal</v-btn>
          <v-btn color="primary" variant="flat" size="small" :loading="isSaving" @click="simpan">
            Simpan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- ── Dialog Hapus ─────────────────────────────────────── -->
    <v-dialog v-model="isDeleteOpen" max-width="420" content-class="tpl-dialog">
      <v-card>
        <v-card-title class="font-weight-bold pa-4">Hapus Template</v-card-title>
        <v-card-text class="text-caption">
          Template <strong>{{ deleteTarget?.nama }}</strong> akan dihapus permanen. SO yang sudah
          dibuat tidak berubah. Kalau hanya ingin berhenti dipakai, nonaktifkan lewat tombol ubah.
        </v-card-text>
        <v-card-actions class="pa-3">
          <v-spacer />
          <v-btn variant="text" size="small" @click="isDeleteOpen = false">Batal</v-btn>
          <v-btn color="error" variant="flat" size="small" @click="hapus">Hapus</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.tpl-container {
  height: 100%;
  overflow-y: auto;
  font-size: 11px;
}
.section-title {
  font-size: 11px;
  font-weight: 800;
  color: rgba(0, 0, 0, 0.6);
  letter-spacing: 0.3px;
}

.tpl-table :deep(th) {
  font-size: 10px !important;
  font-weight: 800 !important;
  background-color: #f5f5f5 !important;
  white-space: nowrap;
}
.tpl-table :deep(td) {
  font-size: 11px !important;
  padding-top: 4px !important;
  padding-bottom: 4px !important;
}
.kriteria-line {
  font-size: 11px;
  line-height: 1.5;
}
.row-nonaktif {
  opacity: 0.55;
}
.preview-box {
  font-family: inherit;
  font-size: 11px;
  line-height: 1.6;
  white-space: pre-wrap;
  background: #fafafa;
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-radius: 6px;
  padding: 8px 10px;
  margin: 0;
}
</style>

<style>
/* Non-scoped: dialog & menu dirender di overlay Vuetify, di luar komponen */
:is(.tpl-container, .tpl-dialog) {
  font-size: 11px;
}
:is(.tpl-container, .tpl-dialog)
  :is(
    .v-field__input,
    .v-field-label,
    .v-label,
    .v-select__selection-text,
    .v-chip,
    .v-btn,
    .v-list-item-title,
    .v-toolbar-title,
    .v-card-title,
    .v-alert,
    .v-messages,
    .text-caption
  ) {
  font-size: 11px !important;
}
:is(.tpl-container, .tpl-dialog) .v-field-label--floating {
  font-size: 10px !important;
}
</style>
