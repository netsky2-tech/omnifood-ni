import { useState } from "react";
import { useForm } from "react-hook-form";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  useIndustryTemplates,
  useApplyIndustryTemplate,
  useCommitImport,
  useUploadImportBatch,
} from "../settings/use-settings";
import { useCreateManualProduct } from "./use-onboarding";
import { useCatalogValues } from "../catalog/use-catalog";
import type { CatalogType } from "../catalog/types";
import { isVersionConflictError } from "./onboarding-api";
import { toast } from "@/hooks/use-toast";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  Sparkles,
  FileSpreadsheet,
  PlusCircle,
  Loader2,
  ShieldCheck,
  Coffee,
  Utensils,
  ShoppingBag,
  Package,
  Download,
  Info,
  AlertCircle,
  AlertTriangle,
} from "lucide-react";
import {
  CANONICAL_PRODUCT_TEMPLATE_CSV,
  type MigrationReport,
} from "../settings/types";
import { MigrationReportCard } from "./migration-report-card";

interface CatalogAcquisitionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigateToTab?: (tab: "fiscal" | "templates" | "import") => void;
}

type AcquisitionMethod = "choice" | "template" | "import" | "manual";

interface ManualProductFormValues {
  name: string;
  sellPrice: number;
  uom: string;
  category_code?: string;
}

function getTemplateIcon(code: string) {
  switch (code) {
    case "CAFETERIA":
      return <Coffee className="h-5 w-5 text-amber-600" />;
    case "BAR_RESTAURANTE":
      return <Utensils className="h-5 w-5 text-emerald-600" />;
    case "RETAIL_MINIMARKET":
      return <ShoppingBag className="h-5 w-5 text-indigo-600" />;
    default:
      return <Package className="h-5 w-5 text-primary" />;
  }
}

export function CatalogAcquisitionModal({
  open,
  onOpenChange,
  onNavigateToTab,
}: CatalogAcquisitionModalProps) {
  const [method, setMethod] = useState<AcquisitionMethod>("choice");
  const [selectedTemplateCode, setSelectedTemplateCode] = useState<string | null>(null);

  // Template query & mutation
  const { data: templates, isLoading: isLoadingTemplates } = useIndustryTemplates();
  const applyTemplateMutation = useApplyIndustryTemplate();

  // Manual product mutation
  const createManualMutation = useCreateManualProduct();

  // T8/S10: master catalog options back the UOM and category selects — the
  // same contract as the products management form. Free-text units or
  // category codes break the canonical UOM/conversion invariant (#901).
  const { data: uomValues } = useCatalogValues("UOM" as CatalogType);
  const { data: categoryValues } = useCatalogValues("SALES_PRODUCT_CATEGORY" as CatalogType);
  // First-use fallback: before the tenant seeds its catalogs (Setup Center
  // "Preparar catálogos base" action), the canonical platform unit UN stays
  // selectable so the form is never a dead end.
  const uomOptions = (() => {
    // Defensive Array.isArray (module precedent): a malformed catalog
    // response degrades to the UN fallback instead of crashing the modal.
    const list = (Array.isArray(uomValues) ? uomValues : []).map((v) => ({
      code: v.code,
      name: v.name,
    }));
    if (!list.some((o) => o.code === "UN")) list.unshift({ code: "UN", name: "Unidad" });
    return list;
  })();

  // CSV Import quick form
  const uploadBatchMutation = useUploadImportBatch();
  const commitImportMutation = useCommitImport();
  const [quickMigrationReport, setQuickMigrationReport] =
    useState<MigrationReport | null>(null);
  const [csvText, setCsvText] = useState("");
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset: resetManualForm,
    formState: { errors: manualErrors, isSubmitting: isSubmittingManual },
  } = useForm<ManualProductFormValues>({
    defaultValues: {
      name: "",
      sellPrice: 35.0,
      uom: "UN",
      // No category by default: an invented "GENERAL" code may not exist in
      // the tenant's category catalog (never silently satisfy a field).
      category_code: "",
    },
  });

  const handleClose = () => {
    setMethod("choice");
    setSelectedTemplateCode(null);
    setCsvText("");
    setImportFeedback(null);
    resetManualForm();
    onOpenChange(false);
  };

  const onManualSubmit = (values: ManualProductFormValues) => {
    createManualMutation.mutate(
      {
        name: values.name.trim(),
        sellPrice: Number(values.sellPrice),
        uom: values.uom?.trim() || "UN",
        category_code: values.category_code?.trim() || undefined,
      },
      {
        onSuccess: () => {
          toast({
            variant: "success",
            title: "Producto creado",
            description: `"${values.name.trim()}" fue agregado al catálogo.`,
          });
          handleClose();
        },
        onError: (err) => {
          toast({
            variant: "destructive",
            title: "Error al crear producto",
            description: getApiErrorMessage(err, "No se pudo guardar el producto."),
          });
        },
      },
    );
  };

  const handleApplyTemplate = (code: string) => {
    setSelectedTemplateCode(code);
    applyTemplateMutation.mutate(
      { code },
      {
        onSuccess: () => {
          toast({
            variant: "success",
            title: "Plantilla aplicada",
            description: "Los productos y recetas iniciales se cargaron exitosamente.",
          });
          handleClose();
        },
        onError: (err) => {
          toast({
            variant: "destructive",
            title: "Error al aplicar plantilla",
            description: getApiErrorMessage(err, "No se pudo aplicar la plantilla."),
          });
        },
      },
    );
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([CANONICAL_PRODUCT_TEMPLATE_CSV], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "plantilla_productos_oficial_v1.0.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleQuickCsvSubmit = async (dryRun = false) => {
    const lines = csvText.trim().split("\n").filter(Boolean);
    if (lines.length <= 1) return;

    const rows = lines.slice(1).map((line) => {
      const parts = line.split(",").map((s) => s.trim());
      return {
        nombre: parts[0] || "Producto",
        precioVenta: parts[1] || "50",
        uom: parts[2] || "UN",
        categoria: parts[3] || undefined,
      };
    });

    try {
      const uploadRes = await uploadBatchMutation.mutateAsync({ rows });
      const commitRes = await commitImportMutation.mutateAsync({
        sessionToken: uploadRes.sessionToken,
        mode: "VALID_ONLY",
        duplicateResolution: "REPLACE",
        dryRun,
      });
      if (commitRes.migrationReport) {
        setQuickMigrationReport(commitRes.migrationReport);
      }
      if (dryRun) {
        setImportFeedback(
          `Simulación completada: ${commitRes.productsCreated} por crear, ${commitRes.productsUpdated} por actualizar.`,
        );
        return;
      }
      setImportFeedback(`¡Importación exitosa! ${commitRes.productsCreated} productos incorporados.`);
      toast({
        variant: "success",
        title: "Importación exitosa",
        description: `${commitRes.productsCreated} productos incorporados correctamente.`,
      });
      if (!commitRes.migrationReport) {
        setTimeout(() => {
          handleClose();
        }, 1200);
      }
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, "No se pudo procesar el archivo");
      setImportFeedback(`Error: ${msg}`);
      toast({
        variant: "destructive",
        title: "Error en importación",
        description: msg,
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v: boolean) => (!v ? handleClose() : onOpenChange(true))}>
      <DialogContent className="sm:max-w-[700px] max-h-[90vh] overflow-y-auto" data-testid="catalog-acquisition-modal">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            <Package className="h-5 w-5 text-primary" />
            Adquisición de Catálogo Vendible
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Elegí cómo querés inicializar los productos de venta para habilitar la caja registradora POS.
          </DialogDescription>
        </DialogHeader>

        {/* Method Selector Cards */}
        {method === "choice" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-4" data-testid="acquisition-choices">
            {/* 1. Industry Templates */}
            <Card
              className="hover:border-primary/60 cursor-pointer transition-all border-border shadow-xs flex flex-col justify-between"
              onClick={() => setMethod("template")}
              data-testid="choose-template-btn"
            >
              <CardHeader className="pb-2">
                <div className="p-2.5 bg-amber-500/10 rounded-md w-fit mb-2">
                  <Sparkles className="h-5 w-5 text-amber-600" />
                </div>
                <CardTitle className="text-sm font-semibold">Plantilla de Industria</CardTitle>
                <CardDescription className="text-xs">
                  Carga catálogo sugerido por giro comercial (Cafetería, Restaurante, Retail).
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0">
                <Badge variant="outline" className="text-[10px] text-amber-700 bg-amber-50">
                  Ruta más rápida
                </Badge>
              </CardContent>
              <CardFooter className="pt-0">
                <Button size="sm" variant="secondary" className="w-full text-xs">
                  Elegir Plantilla
                </Button>
              </CardFooter>
            </Card>

            {/* 2. Manual Product */}
            <Card
              className="hover:border-primary/60 cursor-pointer transition-all border-border shadow-xs flex flex-col justify-between"
              onClick={() => setMethod("manual")}
              data-testid="choose-manual-btn"
            >
              <CardHeader className="pb-2">
                <div className="p-2.5 bg-emerald-500/10 rounded-md w-fit mb-2">
                  <PlusCircle className="h-5 w-5 text-emerald-600" />
                </div>
                <CardTitle className="text-sm font-semibold">Producto Mínimo</CardTitle>
                <CardDescription className="text-xs">
                  Creá tu primer producto manualmente con nombre y precio de venta.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0">
                <Badge variant="outline" className="text-[10px] text-emerald-700 bg-emerald-50">
                  Catálogo propio
                </Badge>
              </CardContent>
              <CardFooter className="pt-0">
                <Button size="sm" variant="secondary" className="w-full text-xs">
                  Crear Manual
                </Button>
              </CardFooter>
            </Card>

            {/* 3. Bulk CSV Import */}
            <Card
              className="hover:border-primary/60 cursor-pointer transition-all border-border shadow-xs flex flex-col justify-between"
              onClick={() => setMethod("import")}
              data-testid="choose-import-btn"
            >
              <CardHeader className="pb-2">
                <div className="p-2.5 bg-blue-500/10 rounded-md w-fit mb-2">
                  <FileSpreadsheet className="h-5 w-5 text-blue-600" />
                </div>
                <CardTitle className="text-sm font-semibold">Carga Masiva CSV</CardTitle>
                <CardDescription className="text-xs">
                  Importá un archivo seguro (.csv) con tu inventario existente.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0">
                <Badge variant="outline" className="text-[10px] text-blue-700 bg-blue-50">
                  Para listas grandes
                </Badge>
              </CardContent>
              <CardFooter className="pt-0">
                <Button size="sm" variant="secondary" className="w-full text-xs">
                  Importar CSV
                </Button>
              </CardFooter>
            </Card>
          </div>
        )}

        {/* METHOD 1: Template Selection View */}
        {method === "template" && (
          <div className="space-y-4 py-2" data-testid="template-selection-view">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-500" />
                Seleccioná una plantilla para tu comercio
              </h4>
              <Button variant="ghost" size="sm" onClick={() => setMethod("choice")} className="text-xs">
                ← Volver
              </Button>
            </div>

            <Alert className="bg-muted/40 border-primary/20 text-xs py-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              <AlertDescription className="text-xs text-muted-foreground">
                Las recetas sugeridas se crean como borrador inicial. No se generan existencias ficticias fuera del Kardex oficial.
              </AlertDescription>
            </Alert>

            {isLoadingTemplates ? (
              <div className="flex items-center justify-center p-8 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin mr-2" />
                <span className="text-xs">Cargando plantillas...</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(templates ?? []).map((tpl) => (
                  <Card key={tpl.code} className="border-border hover:border-primary/50 flex flex-col justify-between">
                    <CardHeader className="p-3 pb-2">
                      <div className="flex items-center justify-between">
                        {getTemplateIcon(tpl.code)}
                        <Badge variant="outline" className="text-[10px]">{tpl.code}</Badge>
                      </div>
                      <CardTitle className="text-xs font-semibold mt-2">{tpl.name}</CardTitle>
                      <CardDescription className="text-[11px] line-clamp-2">{tpl.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="p-3 pt-0 text-[11px] text-muted-foreground space-y-1">
                      <div>Productos: <strong className="text-foreground">{tpl.productCount}</strong></div>
                      <div>Insumos: <strong className="text-foreground">{tpl.insumoCount}</strong></div>
                    </CardContent>
                    <CardFooter className="p-3 pt-0">
                      <Button
                        size="sm"
                        className="w-full text-xs"
                        onClick={() => handleApplyTemplate(tpl.code)}
                        disabled={applyTemplateMutation.isPending}
                        data-testid={`apply-template-btn-${tpl.code}`}
                      >
                        {applyTemplateMutation.isPending && selectedTemplateCode === tpl.code ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                        ) : null}
                        Aplicar
                      </Button>
                    </CardFooter>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {/* METHOD 2: Manual Minimal Product Form */}
        {method === "manual" && (
          <div className="space-y-4 py-2" data-testid="manual-product-view">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold flex items-center gap-2">
                <PlusCircle className="h-4 w-4 text-emerald-600" />
                Crear Producto Mínimo de Venta
              </h4>
              <Button variant="ghost" size="sm" onClick={() => setMethod("choice")} className="text-xs">
                ← Volver
              </Button>
            </div>

            <Alert className="bg-muted/40 border-emerald-500/30 text-xs py-2">
              <Info className="h-4 w-4 text-emerald-600" />
              <AlertDescription className="text-xs text-muted-foreground">
                Un único producto con precio válido mayor a 0 cumple el requisito para habilitar la venta en caja. El costo se calculará en cuanto se registren compras en inventario.
              </AlertDescription>
            </Alert>

            <form onSubmit={handleSubmit(onManualSubmit)} className="space-y-4" data-testid="manual-product-form">
              {createManualMutation.isError && (
                <>
                  {isVersionConflictError(createManualMutation.error) ? (
                    <Alert
                      variant="destructive"
                      data-testid="manual-product-conflict-alert"
                      className="border-amber-500 bg-amber-50/50 text-amber-900"
                    >
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                      <AlertTitle className="font-bold text-amber-900 text-xs">
                        Conflicto de concurrencia detectado. Intente nuevamente.
                      </AlertTitle>
                      <AlertDescription className="text-xs text-amber-800/90 mt-1">
                        La sesión de onboarding fue actualizada concurrentemente desde otra pestaña o dispositivo. Tus datos ingresados se mantienen intactos. Presioná nuevamente para guardar.
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <Alert
                      variant="destructive"
                      data-testid="manual-product-error-alert"
                      className="text-xs py-2"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <AlertTitle className="font-bold text-xs">Error al guardar producto</AlertTitle>
                      <AlertDescription className="text-xs mt-0.5">
                        {getApiErrorMessage(
                          createManualMutation.error,
                          "No se pudo guardar el producto. Verificá los campos e intentá nuevamente.",
                        )}
                      </AlertDescription>
                    </Alert>
                  )}
                </>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="manual-name" className="text-xs">Nombre del Producto *</Label>
                  <Input
                    id="manual-name"
                    placeholder="Ej. Café Americano 8oz"
                    className="text-xs"
                    data-testid="manual-product-name-input"
                    {...register("name", {
                      required: "El nombre es obligatorio",
                      maxLength: { value: 200, message: "El nombre no puede superar 200 caracteres" },
                    })}
                  />
                  {manualErrors.name && (
                    <p className="text-[11px] text-destructive">{manualErrors.name.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="manual-price" className="text-xs">Precio de Venta (C$) *</Label>
                  <Input
                    id="manual-price"
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="40.00"
                    className="text-xs"
                    data-testid="manual-product-price-input"
                    {...register("sellPrice", {
                      required: "El precio debe ser mayor a cero",
                      min: { value: 0.01, message: "El precio debe ser mayor a cero" },
                      validate: {
                        twoDecimals: (v) =>
                          !/\.\d{3,}$/.test(String(v)) || "Usá hasta dos decimales",
                      },
                      valueAsNumber: true,
                    })}
                  />
                  {manualErrors.sellPrice && (
                    <p className="text-[11px] text-destructive">{manualErrors.sellPrice.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="manual-uom" className="text-xs">Unidad de Medida *</Label>
                  <select
                    id="manual-uom"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid="manual-product-uom-input"
                    aria-label="Unidad de medida"
                    {...register("uom", { required: "Elegí la unidad de medida" })}
                  >
                    {uomOptions.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.name} ({o.code})
                      </option>
                    ))}
                  </select>
                  {manualErrors.uom && (
                    <p className="text-[11px] text-destructive">{manualErrors.uom.message}</p>
                  )}
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="manual-category" className="text-xs">Categoría (Opcional)</Label>
                  <select
                    id="manual-category"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid="manual-product-category-input"
                    aria-label="Categoría"
                    {...register("category_code")}
                  >
                    <option value="">Sin categoría</option>
                    {(Array.isArray(categoryValues) ? categoryValues : []).map((v) => (
                      <option key={v.code} value={v.code}>
                        {v.name} ({v.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t">
                <Button type="button" variant="outline" size="sm" onClick={() => setMethod("choice")}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={createManualMutation.isPending || isSubmittingManual}
                  data-testid="submit-manual-product-btn"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white focus-visible:ring-2 focus-visible:ring-[#013a57] focus-visible:ring-offset-2"
                >
                  {createManualMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
                  Guardar producto
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* METHOD 3: Quick CSV Import */}
        {method === "import" && (
          <div className="space-y-4 py-2" data-testid="quick-import-view">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                Carga Masiva CSV Seguro (M4)
              </h4>
              <Button variant="ghost" size="sm" onClick={() => setMethod("choice")} className="text-xs">
                ← Volver
              </Button>
            </div>

            <Alert className="bg-muted/40 border-blue-500/30 text-xs py-2">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              <AlertDescription className="text-xs text-muted-foreground">
                Plantilla estandarizada de importación. No modifica existencias ni costos promedio de Kardex hasta su posterior registro formal.
              </AlertDescription>
            </Alert>

            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Pegá el contenido CSV o descargá la plantilla:</p>
              <Button
                variant="outline"
                size="sm"
                className="text-xs flex items-center gap-1.5"
                onClick={handleDownloadTemplate}
                data-testid="download-csv-template-btn"
              >
                <Download className="h-3.5 w-3.5" />
                Descargar Plantilla CSV
              </Button>
            </div>

            <textarea
              className="w-full h-32 p-2.5 font-mono text-xs rounded-md border border-input bg-background focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              placeholder="nombre,precio_venta,unidad_venta,categoria&#10;Café Latte,60,UN,Bebidas&#10;Torta de Chocolate,75,UN,Postres"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              data-testid="quick-csv-textarea"
            />

            {importFeedback && (
              <p className="text-xs font-medium text-primary text-center">{importFeedback}</p>
            )}

            {quickMigrationReport && (
              <MigrationReportCard report={quickMigrationReport} compact />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
              {onNavigateToTab && (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="text-xs p-0 text-muted-foreground"
                  onClick={() => {
                    handleClose();
                    onNavigateToTab("import");
                  }}
                >
                  Ir al Asistente Avanzado Staging →
                </Button>
              )}
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <Button type="button" variant="outline" size="sm" onClick={() => setMethod("choice")}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleQuickCsvSubmit(true)}
                  disabled={!csvText.trim() || uploadBatchMutation.isPending || commitImportMutation.isPending}
                  data-testid="dry-run-quick-csv-btn"
                >
                  Simular (prueba)
                </Button>
                <Button
                  size="sm"
                  onClick={() => void handleQuickCsvSubmit(false)}
                  disabled={!csvText.trim() || uploadBatchMutation.isPending || commitImportMutation.isPending}
                  data-testid="submit-quick-csv-btn"
                >
                  {(uploadBatchMutation.isPending || commitImportMutation.isPending) && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                  )}
                  Importar y Habilitar
                </Button>
                {quickMigrationReport?.executionType === "committed" && (
                  <Button type="button" variant="outline" size="sm" onClick={handleClose}>
                    Listo, continuar
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
