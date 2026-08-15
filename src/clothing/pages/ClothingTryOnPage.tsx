import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Loader2, Shirt, Upload } from "lucide-react";
import {
  ClothingTryOnError,
  generateClothingTryOn,
  loadClothingCatalog,
  type ClothingCatalog,
  type ClothingColor,
  type ClothingProduct,
} from "../services/clothingService";
import { BODY_TYPES, FITS, SIZES, type BodyType, type Fit, type Size } from "../config";

type PhotoSlot = "front" | "side" | "back";

function PhotoPicker({
  label,
  file,
  onChange,
}: {
  label: string;
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  return (
    <label className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/5 p-4 text-center text-sm text-white/60 transition hover:border-gold/40">
      {file ? (
        <img src={URL.createObjectURL(file)} alt={label} className="h-32 w-24 rounded-lg object-cover" />
      ) : (
        <Upload className="h-6 w-6 text-white/30" />
      )}
      <span>{label}</span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
      />
    </label>
  );
}

export function ClothingTryOnPage() {
  const [catalog, setCatalog] = useState<ClothingCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [productId, setProductId] = useState<string>("");
  const [size, setSize] = useState<Size>("M");
  const [fit, setFit] = useState<Fit>("Regular");
  const [color, setColor] = useState<ClothingColor | null>(null);

  const [height, setHeight] = useState(170);
  const [weight, setWeight] = useState(65);
  const [bodyType, setBodyType] = useState<BodyType>("Regular");
  const [topSize, setTopSize] = useState<Size>("M");
  const [bottomSize, setBottomSize] = useState<Size>("M");
  const [fitPreference, setFitPreference] = useState<Fit>("Regular");
  const [fitNotes, setFitNotes] = useState("");

  const [photos, setPhotos] = useState<Record<PhotoSlot, File | null>>({ front: null, side: null, back: null });
  const [garmentPhoto, setGarmentPhoto] = useState<File | null>(null);

  const [resultImage, setResultImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadClothingCatalog()
      .then((data) => {
        setCatalog(data);
        const first = data.products[0];
        if (first) {
          setProductId(first.id);
          setSize(first.sizes[0]);
          setFit(first.fits[0]);
          setColor(first.colors[0]);
        }
      })
      .catch(() => setCatalogError("Could not load the clothing catalog. Is the backend running?"));
  }, []);

  const product: ClothingProduct | undefined = useMemo(
    () => catalog?.products.find((item) => item.id === productId),
    [catalog, productId],
  );

  function selectProduct(next: ClothingProduct) {
    setProductId(next.id);
    setSize(next.sizes[0]);
    setFit(next.fits[0]);
    setColor(next.colors[0]);
  }

  async function handleGenerate() {
    if (!product || !color) return;
    if (!photos.front || !photos.side || !photos.back) {
      setError("Upload your front, side, and back photos before generating.");
      return;
    }

    setLoading(true);
    setError(null);
    setResultImage(null);
    try {
      const garmentBlob: Blob = garmentPhoto ?? (await fetch(product.imagePath).then((r) => r.blob()));
      const image = await generateClothingTryOn(
        {
          height,
          heightUnit: "cm",
          weight,
          weightUnit: "kg",
          bodyType,
          topSize,
          bottomSize,
          fitPreference,
          skinTone: "#D8A785",
          fitNotes,
        },
        { productId: product.id, size, fit, color },
        { front: photos.front, side: photos.side, back: photos.back },
        garmentBlob,
      );
      setResultImage(image);
    } catch (err) {
      setError(err instanceof ClothingTryOnError ? err.message : "The AI try-on could not be generated.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-midnight px-6 py-10 text-white/90 md:px-16">
      <Link to="/" className="mb-8 inline-flex items-center gap-2 text-sm text-white/50 transition hover:text-gold">
        <ArrowLeft className="h-4 w-4" /> Back
      </Link>

      <header className="mb-10 flex items-center gap-3">
        <Shirt className="h-6 w-6 text-gold" />
        <h1 className="text-2xl font-light tracking-wide">Clothing Try-On</h1>
      </header>

      {catalogError && <p className="mb-6 text-sm text-red-400">{catalogError}</p>}

      {catalog && (
        <div className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          <section className="space-y-8">
            <div>
              <p className="eyebrow mb-3 text-white/40">Garment</p>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {catalog.products.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => selectProduct(item)}
                    className={`rounded-xl border p-2 text-left text-xs transition ${
                      item.id === productId ? "border-gold text-gold" : "border-white/10 text-white/60 hover:border-white/30"
                    }`}
                  >
                    <img
                      src={item.imagePath}
                      alt={item.name}
                      className="mb-2 aspect-square w-full rounded-lg bg-white/5 object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                        (e.currentTarget.nextElementSibling as HTMLElement | null)?.style.setProperty("display", "flex");
                      }}
                    />
                    <div className="mb-2 aspect-square w-full items-center justify-center rounded-lg bg-white/5" style={{ display: "none" }}>
                      <Shirt className="h-6 w-6 text-white/20" />
                    </div>
                    {item.name}
                  </button>
                ))}
              </div>
            </div>

            {product && (
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="text-sm text-white/60">
                  Size
                  <select value={size} onChange={(e) => setSize(e.target.value as Size)} className="mt-1 w-full rounded-lg bg-white/5 p-2">
                    {product.sizes.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm text-white/60">
                  Fit
                  <select value={fit} onChange={(e) => setFit(e.target.value as Fit)} className="mt-1 w-full rounded-lg bg-white/5 p-2">
                    {product.fits.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm text-white/60">
                  Colour
                  <select
                    value={color?.name}
                    onChange={(e) => setColor(product.colors.find((c) => c.name === e.target.value) ?? product.colors[0])}
                    className="mt-1 w-full rounded-lg bg-white/5 p-2"
                  >
                    {product.colors.map((c) => (
                      <option key={c.name} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div>
              <p className="eyebrow mb-3 text-white/40">Your profile</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm text-white/60">
                  Height (cm)
                  <input type="number" value={height} onChange={(e) => setHeight(Number(e.target.value))} className="mt-1 w-full rounded-lg bg-white/5 p-2" />
                </label>
                <label className="text-sm text-white/60">
                  Weight (kg)
                  <input type="number" value={weight} onChange={(e) => setWeight(Number(e.target.value))} className="mt-1 w-full rounded-lg bg-white/5 p-2" />
                </label>
                <label className="text-sm text-white/60">
                  Body type
                  <select value={bodyType} onChange={(e) => setBodyType(e.target.value as BodyType)} className="mt-1 w-full rounded-lg bg-white/5 p-2">
                    {BODY_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm text-white/60">
                  Usual fit preference
                  <select value={fitPreference} onChange={(e) => setFitPreference(e.target.value as Fit)} className="mt-1 w-full rounded-lg bg-white/5 p-2">
                    {FITS.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm text-white/60">
                  Usual top size
                  <select value={topSize} onChange={(e) => setTopSize(e.target.value as Size)} className="mt-1 w-full rounded-lg bg-white/5 p-2">
                    {SIZES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm text-white/60">
                  Usual bottom size
                  <select value={bottomSize} onChange={(e) => setBottomSize(e.target.value as Size)} className="mt-1 w-full rounded-lg bg-white/5 p-2">
                    {SIZES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="mt-4 block text-sm text-white/60">
                Fit notes (optional)
                <textarea
                  value={fitNotes}
                  onChange={(e) => setFitNotes(e.target.value)}
                  maxLength={300}
                  rows={2}
                  className="mt-1 w-full rounded-lg bg-white/5 p-2"
                />
              </label>
            </div>

            <div>
              <p className="eyebrow mb-3 text-white/40">Your photos</p>
              <div className="grid grid-cols-3 gap-3">
                {(["front", "side", "back"] as PhotoSlot[]).map((slot) => (
                  <PhotoPicker
                    key={slot}
                    label={slot}
                    file={photos[slot]}
                    onChange={(file) => setPhotos((prev) => ({ ...prev, [slot]: file }))}
                  />
                ))}
              </div>
            </div>

            <div>
              <p className="eyebrow mb-3 text-white/40">Garment photo (optional — defaults to the catalog shot)</p>
              <div className="w-32">
                <PhotoPicker label="garment" file={garmentPhoto} onChange={setGarmentPhoto} />
              </div>
            </div>

            {error && <p className="text-sm text-red-400">{error}</p>}

            <button
              onClick={handleGenerate}
              disabled={loading || !product}
              className="glass-gold inline-flex h-12 items-center gap-2 rounded-full px-8 text-sm font-medium text-gold-bright transition-all duration-300 hover:scale-[1.03] disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Shirt className="h-4 w-4" />}
              {loading ? "Generating…" : "Generate Try-On"}
            </button>
          </section>

          <section className="flex items-center justify-center rounded-2xl border border-white/10 bg-white/5 p-4">
            {resultImage ? (
              <img src={resultImage} alt="Try-on result" className="max-h-[70vh] w-full rounded-xl object-contain" />
            ) : (
              <p className="text-sm text-white/40">Your rendered try-on will appear here.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export default ClothingTryOnPage;
