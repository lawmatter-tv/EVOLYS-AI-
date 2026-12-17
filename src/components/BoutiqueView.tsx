import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  KeyRound,
  Loader2,
  Lock,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import cvPackImg from '../assets/images/boutique_cv_pack_1795698093736.jpg';
import coachingImg from '../assets/images/boutique_interview_coaching_1795698094363.jpg';
import linkedinKitImg from '../assets/images/boutique_linkedin_kit_1795698094513.jpg';
import careerBundleImg from '../assets/images/boutique_career_bundle_1795698094626.jpg';
import { AppLanguage, BoutiqueOrder, BoutiqueProduct } from '../types';
import { EvolysSquircleIcon } from './EvolysSquircleIcon';
import {
  checkoutBoutiqueCartRequest,
  confirmBoutiqueOrderRequest,
  fetchBoutiqueOrdersRequest,
  fetchBoutiqueProductAccessRequest,
  fetchBoutiqueProductsRequest,
  sanitizeHttpUrl,
} from '../utils/api';
import { CollapsibleSection } from './CollapsibleSection';

const PRODUCT_IMAGES: Record<BoutiqueProduct['imageKey'], string> = {
  cv_pack: cvPackImg,
  interview_coaching: coachingImg,
  linkedin_kit: linkedinKitImg,
  career_bundle: careerBundleImg,
};

interface BoutiqueViewProps {
  language: AppLanguage;
  bearerToken: string | null;
  isSubscriptionExpired?: boolean;
  pendingCheckoutSessionId?: string | null;
  pendingTransactionId?: string | null;
  onClearPendingSession?: () => void;
}

export const BoutiqueView: React.FC<BoutiqueViewProps> = ({
  language,
  bearerToken,
  isSubscriptionExpired = false,
  pendingCheckoutSessionId,
  pendingTransactionId,
  onClearPendingSession,
}) => {
  const isEn = language === 'en';
  const [products, setProducts] = useState<BoutiqueProduct[]>([]);
  const [orders, setOrders] = useState<BoutiqueOrder[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<'all' | BoutiqueProduct['category']>('all');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [checkingOut, setCheckingOut] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<BoutiqueProduct | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [unlockedPayload, setUnlockedPayload] = useState<{
    deliveryContent: string;
    deliveryUrl?: string;
  } | null>(null);
  const [accessLockedReason, setAccessLockedReason] = useState<string | null>(null);
  const [copiedContent, setCopiedContent] = useState(false);
  const [sandboxSession, setSandboxSession] = useState<{
    sessionId: string;
    totalXof: number;
    totalUsd: number;
  } | null>(null);
  const [livePaystackCheckout, setLivePaystackCheckout] = useState<{
    sessionId: string;
    checkoutUrl: string;
    totalXof: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [prodRes, ordRes] = await Promise.all([
        fetchBoutiqueProductsRequest(),
        fetchBoutiqueOrdersRequest(bearerToken).catch(() => ({ orders: [] })),
      ]);
      setProducts(prodRes.products);
      setOrders(ordRes.orders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement de la boutique.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [bearerToken]);

  useEffect(() => {
    if (!pendingCheckoutSessionId && !pendingTransactionId) return;
    confirmBoutiqueOrderRequest(bearerToken, {
      sessionId: pendingCheckoutSessionId || undefined,
      transactionId: pendingTransactionId || undefined,
    })
      .then((res) => {
        setOrders((prev) => [res.order, ...prev.filter((o) => o.id !== res.order.id)]);
        setCart({});
        setNotice(
          isEn
            ? 'Order confirmed! Our team is preparing your EVOLYS access/coaching.'
            : 'Commande EVOLYS Boutique confirmée ! Notre équipe prépare votre accès / session.'
        );
        onClearPendingSession?.();
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Confirmation de commande impossible.');
        onClearPendingSession?.();
      });
  }, [pendingCheckoutSessionId, pendingTransactionId]);

  const filteredProducts = useMemo(
    () => products.filter((p) => categoryFilter === 'all' || p.category === categoryFilter),
    [products, categoryFilter]
  );

  const paidProductIds = useMemo(() => {
    const ids = new Set<string>();
    for (const ord of orders) {
      if (ord.status === 'paid' || ord.status === 'fulfilled') {
        for (const item of ord.items || []) {
          if (item.productId) ids.add(item.productId);
        }
      }
    }
    return ids;
  }, [orders]);

  const isProductUnlocked = (prod: BoutiqueProduct) =>
    Boolean(prod.freeAccessWithoutSubscription || prod.priceXof === 0 || paidProductIds.has(prod.id));

  const openProductModal = async (prod: BoutiqueProduct) => {
    setSelectedProduct(prod);
    setUnlockedPayload(null);
    setAccessLockedReason(null);
    setCopiedContent(false);
    setAccessLoading(true);
    try {
      const res = await fetchBoutiqueProductAccessRequest(bearerToken, prod.id);
      setUnlockedPayload({
        deliveryContent: res.deliveryContent,
        deliveryUrl: res.deliveryUrl,
      });
    } catch (err) {
      setAccessLockedReason(
        err instanceof Error
          ? err.message
          : 'Commandez ce produit spécifique pour débloquer son contenu complet.'
      );
    } finally {
      setAccessLoading(false);
    }
  };

  const handleDownloadDeliveryTxt = (prod: BoutiqueProduct, content: string) => {
    const blob = new Blob([`${prod.title}\n${'='.repeat(prod.title.length)}\n\n${content}`], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${prod.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'evolys-produit'}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const cartEntries = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([productId, quantity]) => ({
        product: products.find((p) => p.id === productId),
        quantity,
      }))
      .filter((item): item is { product: BoutiqueProduct; quantity: number } => Boolean(item.product));
  }, [cart, products]);

  const totalItems = cartEntries.reduce((sum, item) => sum + item.quantity, 0);
  const totalXof = cartEntries.reduce((sum, item) => sum + item.product.priceXof * item.quantity, 0);
  const totalUsd = cartEntries.reduce((sum, item) => sum + item.product.priceUsd * item.quantity, 0);

  const addToCart = (productId: string) => {
    setCart((prev) => ({ ...prev, [productId]: Math.min(10, (prev[productId] || 0) + 1) }));
    setCartOpen(true);
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) => {
      const next = (prev[productId] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: Math.min(10, next) };
    });
  };

  const handleCheckout = async () => {
    if (cartEntries.length === 0) return;
    setCheckingOut(true);
    setError(null);
    setNotice(null);
    try {
      const res = await checkoutBoutiqueCartRequest(bearerToken, {
        items: cartEntries.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
        successUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
      });
      if (res.checkoutUrl) {
        const safeCheckout = sanitizeHttpUrl(res.checkoutUrl);
        let isPaystackHost = false;
        if (safeCheckout) {
          try {
            const parsedHost = new URL(safeCheckout).hostname.toLowerCase();
            isPaystackHost =
              parsedHost === 'paystack.com' || parsedHost.endsWith('.paystack.com');
          } catch {
            isPaystackHost = false;
          }
        }
        if (safeCheckout && safeCheckout.startsWith('https://') && isPaystackHost) {
          const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
          if (!isInIframe) {
            window.location.assign(safeCheckout);
            return;
          }
          setLivePaystackCheckout({
            sessionId: res.sessionId,
            checkoutUrl: safeCheckout,
            totalXof: res.totalXof,
          });
          return;
        }
      }
      setSandboxSession({
        sessionId: res.sessionId,
        totalXof: res.totalXof,
        totalUsd: res.totalUsd,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du paiement Boutique.');
    } finally {
      setCheckingOut(false);
    }
  };

  const handleConfirmSandboxOrder = async () => {
    if (!sandboxSession) return;
    setCheckingOut(true);
    try {
      const res = await confirmBoutiqueOrderRequest(bearerToken, {
        sessionId: sandboxSession.sessionId,
      });
      setOrders((prev) => [res.order, ...prev.filter((o) => o.id !== res.order.id)]);
      setCart({});
      setSandboxSession(null);
      setCartOpen(false);
      setNotice(
        isEn
          ? 'Boutique order confirmed!'
          : 'Commande EVOLYS Boutique confirmée avec succès !'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de confirmation.');
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
      {/* Storefront Hero Header */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-2.5 text-xs font-semibold text-[var(--accent-text)]">
            <EvolysSquircleIcon variant="shop" tone="amber" size="sm" />
            <span>{isEn ? 'EVOLYS Boutique · Career Packs & Coaching' : 'Boutique EVOLYS · Ressources & Coaching Carrière'}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            {isEn
              ? 'Executive CV Templates, LinkedIn Kits & 1-on-1 Coaching'
              : 'Kits Carrière, Modèles Exécutifs & Coaching Individuel'}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            {isEn
              ? 'Instant digital assets and dedicated interview coaching payable via Mobile Money or bank card (Paystack).'
              : 'Complétez votre candidature avec des modèles ATS haute couture et des sessions 1-à-1 payables par Mobile Money ou carte via Paystack.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-full transition-all cursor-pointer shrink-0 whitespace-nowrap"
        >
          <ShoppingBag className="w-4 h-4" />
          <span>{isEn ? 'Cart' : 'Mon panier'}</span>
          <span className="font-mono-tabular">({totalItems})</span>
        </button>
      </div>

      {isSubscriptionExpired && (
        <div className="p-4 rounded-[18px] bg-[var(--accent-soft)] border border-[var(--accent)]/25 flex items-start gap-3 text-xs sm:text-sm text-[var(--text-primary)]">
          <Unlock className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">
              {isEn
                ? 'Free trial ended — EVOLYS Boutique remains open without a subscription'
                : 'Essai terminé : la Boutique EVOLYS et vos produits spécifiques restent accessibles sans abonnement.'}
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {isEn
                ? 'Browse freely, unlock free specific resources directly, or purchase individual items anytime.'
                : 'Consultez le catalogue librement, accédez immédiatement aux produits spécifiques ou achetez un article à l’unité.'}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-[16px] border text-xs sm:text-sm font-medium flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-err-bg)',
            color: 'var(--status-err)',
            borderColor: 'var(--status-err)',
          }}
        >
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          className="p-4 rounded-[16px] border text-xs sm:text-sm font-semibold flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-ok-bg)',
            color: 'var(--status-ok)',
            borderColor: 'var(--status-ok)',
          }}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Segmented Category Filter */}
      {products.length > 0 && (
        <div className="flex items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-full w-fit overflow-x-auto no-scrollbar max-w-full">
          {(
            [
              { id: 'all', label: isEn ? 'All Items' : 'Tout voir' },
              { id: 'cv_pack', label: isEn ? 'CV Packs' : 'Packs CV' },
              { id: 'coaching', label: 'Coaching 1-à-1' },
              { id: 'linkedin', label: 'Kit LinkedIn' },
              { id: 'bundle', label: isEn ? 'Bundles' : 'Coffrets' },
            ] as const
          ).map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`min-h-[36px] px-4 py-1.5 text-xs font-semibold rounded-full whitespace-nowrap cursor-pointer transition-all ${
                categoryFilter === cat.id
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      )}

      {/* Product Grid */}
      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
          <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-text)]" />
          {isEn ? 'Loading Boutique...' : 'Chargement de la boutique EVOLYS...'}
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-10 text-center space-y-2.5">
          <ShoppingBag className="w-9 h-9 text-[var(--accent-text)] mx-auto" />
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            {isEn
              ? 'EVOLYS Boutique in preparation'
              : 'Boutique EVOLYS en préparation'}
          </h2>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
            {isEn
              ? 'No items have been published yet. Official career packs and coaching services will appear here once added by the EVOLYS team.'
              : 'Aucun produit publié pour le moment. Les ressources et services officiels apparaîtront ici dès leur mise en ligne par l’administrateur EVOLYS.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredProducts.map((prod) => {
            const imgSrc = PRODUCT_IMAGES[prod.imageKey] || prod.imageUrl;
            const inCartQty = cart[prod.id] || 0;
            const unlocked = isProductUnlocked(prod);
            return (
              <article
                key={prod.id}
                className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] overflow-hidden flex flex-col justify-between transition-all hover:border-[var(--accent)]/40"
              >
                <div>
                  <div className="aspect-[4/3] bg-[var(--bg-grouped)] relative overflow-hidden flex items-center justify-center">
                    {imgSrc ? (
                      <img
                        src={imgSrc}
                        alt={prod.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-[var(--text-secondary)] p-6 text-center">
                        <Briefcase className="w-8 h-8 text-[var(--accent-text)]" />
                        <span className="text-xs font-semibold">{prod.title}</span>
                      </div>
                    )}
                    {unlocked && (
                      <span
                        className="absolute top-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-[var(--status-ok)]/30"
                        style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
                      >
                        <Unlock className="w-3 h-3" />
                        {prod.freeAccessWithoutSubscription || prod.priceXof === 0
                          ? isEn
                            ? 'Open Access'
                            : 'Accès libre'
                          : isEn
                            ? 'Purchased'
                            : 'Débloqué'}
                      </span>
                    )}
                  </div>

                  <div className="p-5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                      <span>
                        {prod.deliveryType === 'session_booking'
                          ? 'Session 1-à-1'
                          : 'Téléchargement immédiat'}
                      </span>
                      {prod.badge && (
                        <span className="font-semibold text-[var(--accent-text)]">{prod.badge}</span>
                      )}
                    </div>

                    <h2 className="text-base font-bold text-[var(--text-primary)] leading-snug">
                      {prod.title}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {prod.description}
                    </p>

                    <ul className="space-y-1 pt-1">
                      {prod.features.slice(0, 3).map((feat, idx) => (
                        <li key={idx} className="text-xs text-[var(--text-primary)] flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="px-5 pb-5 pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <p className="text-base font-bold font-mono-tabular text-[var(--text-primary)]">
                      {prod.priceXof === 0
                        ? isEn
                          ? 'Free'
                          : 'Gratuit'
                        : `${prod.priceXof.toLocaleString('fr-FR')} FCFA`}
                    </p>
                    <p className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                      {prod.priceXof === 0
                        ? isEn
                          ? 'No subscription needed'
                          : 'Sans abonnement'
                        : `${prod.priceUsd.toFixed(2)} $ USD`}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void openProductModal(prod)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-[0.985] cursor-pointer whitespace-nowrap transition-all"
                    >
                      {unlocked ? <Unlock className="w-3.5 h-3.5 text-[var(--accent-text)]" /> : <Eye className="w-3.5 h-3.5" />}
                      {unlocked
                        ? isEn
                          ? 'Open Product'
                          : 'Accéder'
                        : isEn
                          ? 'Details'
                          : 'Détails'}
                    </button>
                    {!unlocked && (
                      <button
                        type="button"
                        onClick={() => addToCart(prod.id)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-full transition-all cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {inCartQty > 0
                          ? isEn
                            ? `Add (${inCartQty})`
                            : `Ajouter (${inCartQty})`
                          : isEn
                            ? 'Buy'
                            : 'Acheter'}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* User Orders History */}
      {orders.length > 0 && (
        <CollapsibleSection
          title={isEn ? 'My Orders & Coaching Bookings' : 'Mes achats & réservations EVOLYS'}
          metaText={`${orders.length}`}
          defaultOpen
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3">
            {orders.map((ord) => (
              <div
                key={ord.id}
                className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-[16px] space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--text-primary)]">
                    Commande {ord.id}
                  </span>
                  <span
                    className="font-semibold px-2.5 py-0.5 rounded-full text-[11px]"
                    style={
                      ord.status === 'paid' || ord.status === 'fulfilled'
                        ? { backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }
                        : { backgroundColor: 'var(--status-warn-bg)', color: 'var(--status-warn)' }
                    }
                  >
                    {ord.status === 'paid' || ord.status === 'fulfilled' ? 'Payée' : 'En attente'}
                  </span>
                </div>
                <p className="text-[var(--text-secondary)]">
                  {ord.items.map((i) => `${i.quantity}x ${i.title}`).join(', ')}
                </p>
                <p className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                  {ord.totalXof.toLocaleString('fr-FR')} FCFA · {new Date(ord.createdAt).toLocaleDateString()}
                </p>
              </div>
            ))}
          </div>
        </CollapsibleSection>
      )}

      {/* Slide-over Cart Drawer */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md tg-glass-sheet h-full border-l border-[var(--border-hairline)] flex flex-col justify-between p-5 sm:p-6">
            <div className="space-y-4 overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-[var(--border-hairline)]">
                <h2 className="text-base font-bold text-[var(--text-primary)] inline-flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-[var(--accent-text)]" />
                  {isEn ? 'EVOLYS Cart' : 'Votre panier EVOLYS'}
                </h2>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  className="w-9 h-9 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {cartEntries.length === 0 ? (
                <p className="py-10 text-xs text-[var(--text-secondary)] text-center">
                  {isEn
                    ? 'Your cart is empty. Select a career pack or coaching session to begin.'
                    : 'Votre panier est vide. Ajoutez un kit carrière ou un coaching ci-contre.'}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {cartEntries.map(({ product, quantity }) => (
                    <div
                      key={product.id}
                      className="p-3.5 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {product.title}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                          {(product.priceXof * quantity).toLocaleString('fr-FR')} FCFA
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateQty(product.id, -1)}
                          className="w-7 h-7 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer hover:border-[var(--accent)]"
                        >
                          {quantity === 1 ? <Trash2 className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                        </button>
                        <span className="w-6 text-center text-xs font-bold font-mono-tabular">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(product.id, 1)}
                          className="w-7 h-7 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer hover:border-[var(--accent)]"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {livePaystackCheckout && (
                <div className="p-4 rounded-[18px] bg-[var(--accent-soft)] border border-[var(--accent)]/25 space-y-2.5 text-xs">
                  <p className="font-bold text-[var(--text-primary)]">
                    {isEn
                      ? `Paystack checkout ready (${livePaystackCheckout.totalXof.toLocaleString('fr-FR')} FCFA)`
                      : `Lien Paystack prêt (${livePaystackCheckout.totalXof.toLocaleString('fr-FR')} FCFA)`}
                  </p>
                  <a
                    href={sanitizeHttpUrl(livePaystackCheckout.checkoutUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] text-white font-semibold cursor-pointer transition-all"
                  >
                    <ExternalLink className="w-4 h-4" />
                    {isEn ? 'Proceed to Paystack Checkout' : 'Continuer vers Paystack'}
                  </a>
                </div>
              )}

              {sandboxSession && (
                <div className="p-4 rounded-[18px] bg-[var(--accent-soft)] border border-[var(--accent)]/25 space-y-2.5 text-xs">
                  <p className="font-bold text-[var(--text-primary)]">
                    {isEn
                      ? `Order confirmation (${sandboxSession.totalXof.toLocaleString('fr-FR')} FCFA)`
                      : `Finalisation de commande (${sandboxSession.totalXof.toLocaleString('fr-FR')} FCFA)`}
                  </p>
                  <button
                    type="button"
                    disabled={checkingOut}
                    onClick={() => void handleConfirmSandboxOrder()}
                    className="w-full min-h-[40px] px-4 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] text-white font-semibold cursor-pointer transition-all"
                  >
                    Confirmer la commande
                  </button>
                </div>
              )}
            </div>

            {cartEntries.length > 0 && (
              <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
                <div className="flex items-center justify-between text-sm font-bold text-[var(--text-primary)]">
                  <span>{isEn ? 'Total' : 'Total à régler'}</span>
                  <span className="font-mono-tabular">
                    {totalXof.toLocaleString('fr-FR')} FCFA ({totalUsd.toFixed(2)} $)
                  </span>
                </div>
                <button
                  type="button"
                  disabled={checkingOut}
                  onClick={() => void handleCheckout()}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] disabled:opacity-60 rounded-full transition-all cursor-pointer"
                >
                  {checkingOut ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShoppingBag className="w-4 h-4" />
                  )}
                  {isEn ? 'Pay with Paystack' : 'Payer avec Paystack'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Product Detail & Specific Product Access Modal */}
      {selectedProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl tg-glass-sheet border border-[var(--border-hairline)] rounded-[24px] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
                  {selectedProduct.deliveryType === 'session_booking'
                    ? 'Coaching 1-à-1 EVOLYS'
                    : 'Produit spécifique EVOLYS'}
                </p>
                <h2 className="text-lg font-bold text-[var(--text-primary)] mt-0.5">
                  {selectedProduct.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                className="w-9 h-9 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              {selectedProduct.description}
            </p>

            {selectedProduct.features.length > 0 && (
              <ul className="space-y-1.5">
                {selectedProduct.features.map((feat, idx) => (
                  <li key={idx} className="text-xs text-[var(--text-primary)] flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            )}

            {accessLoading ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-text)]" />
                <span>Vérification de votre accès produit...</span>
              </div>
            ) : unlockedPayload ? (
              <div className="space-y-3 p-4 rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--accent)]/30">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-ok)]">
                    <KeyRound className="w-3.5 h-3.5" />
                    Produit débloqué (accessible sans abonnement)
                  </span>
                </div>
                <pre className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[14px] p-3 max-h-60 overflow-y-auto font-sans">
                  {unlockedPayload.deliveryContent}
                </pre>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard
                        ?.writeText(unlockedPayload.deliveryContent)
                        .then(() => setCopiedContent(true))
                        .catch(() => {});
                    }}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer hover:bg-[var(--bg-elevated)]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedContent ? 'Copié' : 'Copier le contenu'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadDeliveryTxt(selectedProduct, unlockedPayload.deliveryContent)
                    }
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Télécharger (.txt)
                  </button>
                  {(() => {
                    const safeUrl = sanitizeHttpUrl(unlockedPayload.deliveryUrl);
                    if (!safeUrl) return null;
                    return (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-xs font-semibold text-[var(--accent-text)]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Ouvrir la ressource
                      </a>
                    );
                  })()}
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-3">
                <div className="flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                  <Lock className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                  <span>
                    {accessLockedReason ||
                      'Cet article spécifique est disponible à l’achat individuel même sans abonnement actif.'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-sm font-bold font-mono-tabular text-[var(--text-primary)]">
                    {selectedProduct.priceXof.toLocaleString('fr-FR')} FCFA ({selectedProduct.priceUsd.toFixed(2)} $)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      addToCart(selectedProduct.id);
                      setSelectedProduct(null);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-full cursor-pointer transition-all"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    Acheter ce produit
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
