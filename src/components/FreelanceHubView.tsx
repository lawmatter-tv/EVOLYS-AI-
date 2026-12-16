import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Search,
  Send,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { EvolysSquircleIcon } from './EvolysSquircleIcon';
import {
  AppLanguage,
  FreelancePostKind,
  FreelancePostRecord,
  FreelanceProposalRecord,
  OnlineFreelanceJobItem,
  StructuredCvData,
  UserAccountProfile,
} from '../types';
import {
  connectFreelancePostRequest,
  createFreelancePostRequest,
  deleteFreelancePostRequest,
  fetchFreelanceFeedRequest,
  openExternalUrl,
  searchOnlineFreelanceJobsRequest,
  updateFreelancePostRequest,
  updateFreelanceProposalStatusRequest,
} from '../utils/api';

interface FreelanceHubViewProps {
  language: AppLanguage;
  bearerToken?: string | null;
  currentUser: UserAccountProfile;
  activeStructuredCv?: StructuredCvData | null;
  targetRole: string;
  userLocality: string;
  refreshTick?: number;
  onOpenBilling?: () => void;
}

type FreelanceTab = 'missions' | 'talents' | 'exchanges';

const CATEGORIES_FR = [
  'Développement Web & App',
  'Design & Vidéo',
  'Rédaction & Traduction',
  'Bureautique & Assistanat',
  'Comptabilité & Gestion',
  'Marketing & Réseaux',
  'Support & Service Client',
  'Autre',
];

const CATEGORIES_EN = [
  'Web & App Development',
  'Design & Video',
  'Writing & Translation',
  'Admin & Virtual Assistant',
  'Accounting & Finance',
  'Marketing & Social Media',
  'Customer Support',
  'Other',
];

export const FreelanceHubView: React.FC<FreelanceHubViewProps> = ({
  language,
  bearerToken,
  currentUser,
  activeStructuredCv,
  targetRole,
  userLocality,
  refreshTick = 0,
  onOpenBilling,
}) => {
  const isEn = language === 'en';
  const categories = isEn ? CATEGORIES_EN : CATEGORIES_FR;

  const [tab, setTab] = useState<FreelanceTab>('missions');
  const [posts, setPosts] = useState<FreelancePostRecord[]>([]);
  const [myPosts, setMyPosts] = useState<FreelancePostRecord[]>([]);
  const [receivedProposals, setReceivedProposals] = useState<FreelanceProposalRecord[]>([]);
  const [sentProposals, setSentProposals] = useState<FreelanceProposalRecord[]>([]);
  const [isLoadingFeed, setIsLoadingFeed] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [needsBilling, setNeedsBilling] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [feedFilterQuery, setFeedFilterQuery] = useState('');
  const [feedFilterCategory, setFeedFilterCategory] = useState('');

  // Online Freelance Search state
  const [onlineQuery, setOnlineQuery] = useState(
    () => targetRole.trim() || activeStructuredCv?.headline || ''
  );
  const [onlineJobs, setOnlineJobs] = useState<OnlineFreelanceJobItem[]>([]);
  const [onlineLinks, setOnlineLinks] = useState<Array<{ title: string; url: string }>>([]);
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);

  // Create Post Drawer / Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [postKind, setPostKind] = useState<FreelancePostKind>('talent_offer');
  const [postTitle, setPostTitle] = useState('');
  const [postCategory, setPostCategory] = useState(categories[0]);
  const [postDescription, setPostDescription] = useState('');
  const [postSkills, setPostSkills] = useState('');
  const [postBudget, setPostBudget] = useState('');
  const [postDuration, setPostDuration] = useState('');
  const [postRemote, setPostRemote] = useState(true);
  const [postLocality, setPostLocality] = useState(userLocality || "Côte d'Ivoire");
  const [postPortfolioUrl, setPostPortfolioUrl] = useState('');
  const [postAvailability, setPostAvailability] = useState('');
  const [isSubmittingPost, setIsSubmittingPost] = useState(false);

  // Connect / Proposal Modal
  const [connectTarget, setConnectTarget] = useState<FreelancePostRecord | null>(null);
  const [connectMessage, setConnectMessage] = useState('');
  const [connectRate, setConnectRate] = useState('');
  const [connectAvailability, setConnectAvailability] = useState('');
  const [connectPortfolio, setConnectPortfolio] = useState('');
  const [isSendingProposal, setIsSendingProposal] = useState(false);

  // Proposal replies & delete confirms
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [updatingProposalId, setUpdatingProposalId] = useState<string | null>(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);

  const loadFeed = async () => {
    setIsLoadingFeed(true);
    setFeedError(null);
    try {
      const res = await fetchFreelanceFeedRequest(bearerToken);
      setPosts(res.posts || []);
      setMyPosts(res.myPosts || []);
      setReceivedProposals(res.receivedProposals || []);
      setSentProposals(res.sentProposals || []);
    } catch (err) {
      setFeedError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Unable to load freelance hub.'
            : 'Impossible de charger l’espace freelance.'
      );
    } finally {
      setIsLoadingFeed(false);
    }
  };

  useEffect(() => {
    void loadFeed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bearerToken, refreshTick]);

  const handlePrefillFromCv = () => {
    if (!activeStructuredCv) return;
    setPostKind('talent_offer');
    if (activeStructuredCv.headline || targetRole) {
      setPostTitle(
        activeStructuredCv.headline ||
          targetRole ||
          (isEn ? 'Available Freelance Specialist' : 'Freelance disponible pour missions courtes')
      );
    }
    if (activeStructuredCv.summary) {
      setPostDescription(activeStructuredCv.summary);
    }
    if (Array.isArray(activeStructuredCv.skills) && activeStructuredCv.skills.length > 0) {
      setPostSkills(activeStructuredCv.skills.slice(0, 8).join(', '));
    }
    if (activeStructuredCv.location) {
      setPostLocality(activeStructuredCv.location);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedError(null);
    setNeedsBilling(false);
    if (!postTitle.trim() || !postDescription.trim()) {
      setFeedError(
        isEn
          ? 'Please provide a clear title and description.'
          : 'Veuillez renseigner un titre et une description claire.'
      );
      return;
    }
    setIsSubmittingPost(true);
    try {
      await createFreelancePostRequest(bearerToken, {
        kind: postKind,
        title: postTitle.trim(),
        category: postCategory,
        description: postDescription.trim(),
        skills: postSkills,
        budgetLabel:
          postBudget.trim() || (isEn ? 'Negotiable' : 'À négocier selon mission'),
        durationLabel:
          postDuration.trim() || (isEn ? 'Short mission / Flexible' : 'Mission courte / Flexible'),
        remote: postRemote,
        locality: postLocality.trim() || userLocality || "Côte d'Ivoire",
        portfolioUrl: postPortfolioUrl.trim() || undefined,
        availabilityLabel: postAvailability.trim() || undefined,
      });
      setCreateOpen(false);
      setPostTitle('');
      setPostDescription('');
      setPostSkills('');
      setPostBudget('');
      setPostDuration('');
      setPostPortfolioUrl('');
      setPostAvailability('');
      setActionNotice(
        isEn
          ? 'Your freelance post is now live for EVOLYS members and recruiters.'
          : 'Votre annonce freelance est maintenant visible sur EVOLYS.'
      );
      await loadFeed();
      setTab(postKind === 'talent_offer' ? 'talents' : 'missions');
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      setNeedsBilling(status === 402 || code === 'SUBSCRIPTION_REQUIRED');
      setFeedError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Unable to publish post.'
            : 'Impossible de publier cette annonce.'
      );
    } finally {
      setIsSubmittingPost(false);
    }
  };

  const handleSendProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectTarget) return;
    setFeedError(null);
    setNeedsBilling(false);
    if (connectMessage.trim().length < 10) {
      setFeedError(
        isEn
          ? 'Write a short message introducing how you can help (at least 10 characters).'
          : 'Écrivez un message clair expliquant votre proposition (au moins 10 caractères).'
      );
      return;
    }
    setIsSendingProposal(true);
    try {
      await connectFreelancePostRequest(bearerToken, connectTarget.id, {
        message: connectMessage.trim(),
        proposedRate: connectRate.trim() || undefined,
        availability: connectAvailability.trim() || undefined,
        portfolioUrl: connectPortfolio.trim() || undefined,
        proposerHeadline: targetRole.trim() || activeStructuredCv?.headline || undefined,
      });
      setConnectTarget(null);
      setConnectMessage('');
      setConnectRate('');
      setConnectAvailability('');
      setConnectPortfolio('');
      setActionNotice(
        isEn
          ? 'Proposal sent. The member has been notified in real time.'
          : 'Proposition envoyée ! Le membre a été notifié en temps réel.'
      );
      await loadFeed();
      setTab('exchanges');
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      setNeedsBilling(status === 402 || code === 'SUBSCRIPTION_REQUIRED');
      setFeedError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Unable to send proposal.'
            : 'Impossible d’envoyer votre proposition.'
      );
    } finally {
      setIsSendingProposal(false);
    }
  };

  const handleUpdateProposalStatus = async (
    proposalId: string,
    status: 'in_discussion' | 'accepted' | 'declined'
  ) => {
    setUpdatingProposalId(proposalId);
    setFeedError(null);
    try {
      await updateFreelanceProposalStatusRequest(bearerToken, proposalId, {
        status,
        ownerReply: replyDrafts[proposalId]?.trim() || undefined,
      });
      setActionNotice(
        status === 'accepted'
          ? isEn
            ? 'Proposal accepted! Contact details are now unlocked.'
            : 'Proposition acceptée ! Vos coordonnées sont maintenant partagées.'
          : status === 'in_discussion'
            ? isEn
              ? 'Discussion started — contact details unlocked.'
              : 'Échange démarré — coordonnées débloquées.'
            : isEn
              ? 'Proposal declined.'
              : 'Proposition déclinée.'
      );
      await loadFeed();
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Erreur de mise à jour.');
    } finally {
      setUpdatingProposalId(null);
    }
  };

  const handleTogglePostStatus = async (
    post: FreelancePostRecord,
    nextStatus: 'open' | 'paused' | 'closed'
  ) => {
    try {
      await updateFreelancePostRequest(bearerToken, post.id, { status: nextStatus });
      await loadFeed();
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Erreur de mise à jour.');
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await deleteFreelancePostRequest(bearerToken, postId);
      setConfirmDeletePostId(null);
      await loadFeed();
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Impossible de supprimer.');
    }
  };

  const handleSearchOnlineJobs = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSearchingOnline(true);
    setOnlineError(null);
    setNeedsBilling(false);
    try {
      const res = await searchOnlineFreelanceJobsRequest(bearerToken, {
        query: onlineQuery.trim() || targetRole.trim() || undefined,
        skills: activeStructuredCv?.skills?.slice(0, 6) || [],
        locality: userLocality,
        language,
      });
      setOnlineJobs(res.jobs || []);
      setOnlineLinks(res.groundingLinks || []);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      setNeedsBilling(status === 402 || code === 'SUBSCRIPTION_REQUIRED');
      setOnlineError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Online search failed.'
            : 'Erreur lors de la recherche de missions en ligne.'
      );
    } finally {
      setIsSearchingOnline(false);
    }
  };

  const filterPosts = (list: FreelancePostRecord[]) => {
    const q = feedFilterQuery.trim().toLowerCase();
    const cat = feedFilterCategory.trim().toLowerCase();
    return list.filter((p) => {
      if (p.status === 'closed') return false;
      if (cat && p.category.toLowerCase() !== cat) return false;
      if (q) {
        const hay = `${p.title} ${p.description} ${p.category} ${p.skills.join(' ')} ${p.locality}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  };

  const missionPosts = filterPosts(posts.filter((p) => p.kind !== 'talent_offer'));
  const talentPosts = filterPosts(posts.filter((p) => p.kind === 'talent_offer'));

  const proposalStatusText = (status: FreelanceProposalRecord['status']) => {
    if (status === 'accepted') return isEn ? 'Accepted' : 'Acceptée';
    if (status === 'in_discussion') return isEn ? 'In Discussion' : 'En discussion';
    if (status === 'declined') return isEn ? 'Declined' : 'Déclinée';
    return isEn ? 'Pending' : 'En attente';
  };

  const proposalStatusColor = (status: FreelanceProposalRecord['status']) => {
    if (status === 'accepted') return 'var(--status-ok)';
    if (status === 'in_discussion') return 'var(--accent-text)';
    if (status === 'declined') return 'var(--status-err)';
    return 'var(--status-warn)';
  };

  const kindLabel = (kind: FreelancePostKind) => {
    if (kind === 'talent_offer') return isEn ? 'Freelance Talent' : 'Talent Freelance';
    if (kind === 'recruiter_gig') return isEn ? 'Recruiter Mission' : 'Mission Recruteur';
    return isEn ? 'Client Mission' : 'Mission Membre / Client';
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] p-5 sm:p-7 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
              <EvolysSquircleIcon variant="laptop" tone="cyan" size="sm" />
              <span>{isEn ? 'EVOLYS Freelance & Short Missions' : 'EVOLYS · Freelance & Missions Courtes'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
              {isEn
                ? 'Work Directly via EVOLYS & Connect with Clients'
                : 'Travailler en freelance & trouver des missions depuis EVOLYS'}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
              {isEn
                ? 'Offer your skills, respond to short missions from EVOLYS members and recruiters, or search live remote freelance jobs while waiting for full-time offers.'
                : 'Proposez vos compétences, décrochez des missions courtes auprès des membres et recruteurs, ou trouvez des jobs freelance en ligne sans attendre le grand contrat.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            {isEn ? 'Publish Profile / Mission' : 'Publier profil / mission'}
          </button>
        </div>

        {/* Navigation Tabs & Filters */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl w-fit">
            <button
              type="button"
              onClick={() => setTab('missions')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
                tab === 'missions'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5" />
              {isEn ? 'Missions & Online Jobs' : 'Missions & Jobs en ligne'}
            </button>
            <button
              type="button"
              onClick={() => setTab('talents')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
                tab === 'talents'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              {isEn ? 'EVOLYS Freelancers' : 'Talents & Freelances'}
              <span className="font-mono-tabular">({talentPosts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('exchanges')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
                tab === 'exchanges'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              {isEn ? 'My Exchanges & Posts' : 'Mes échanges & annonces'}
              <span className="font-mono-tabular">
                ({receivedProposals.length + sentProposals.length})
              </span>
            </button>
          </div>

          {tab !== 'exchanges' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={feedFilterQuery}
                  onChange={(e) => setFeedFilterQuery(e.target.value)}
                  placeholder={isEn ? 'Filter skills or keywords...' : 'Filtrer mot-clé, compétence...'}
                  className="min-h-[38px] pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
                />
              </div>
              <select
                value={feedFilterCategory}
                onChange={(e) => setFeedFilterCategory(e.target.value)}
                aria-label={isEn ? 'Category' : 'Catégorie'}
                className="min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
              >
                <option value="">{isEn ? 'All categories' : 'Toutes catégories'}</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {actionNotice && (
        <div
          className="p-3.5 rounded-[14px] border border-[var(--border-hairline)] flex items-center justify-between gap-3 text-xs font-medium"
          style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
        >
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="cursor-pointer opacity-75 hover:opacity-100"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedError && (
        <div
          role="alert"
          className="p-4 rounded-[16px] text-sm space-y-2.5 border border-[var(--border-hairline)]"
          style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}
        >
          <p>{feedError}</p>
          {needsBilling && onOpenBilling && (
            <button
              type="button"
              onClick={onOpenBilling}
              className="min-h-[38px] inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
            >
              {isEn ? 'Activate EVOLYS Plan' : 'Activer mon abonnement EVOLYS'}
            </button>
          )}
        </div>
      )}

      {tab === 'missions' && (
        <div className="space-y-6">
          {/* EVOLYS Peer & Recruiter Missions */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                {isEn
                  ? 'Short Missions from EVOLYS Members & Recruiters'
                  : 'Missions courtes des membres & recruteurs EVOLYS'}
              </h2>
              <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                {missionPosts.length} {isEn ? 'open' : 'ouvertes'}
              </span>
            </div>

            {isLoadingFeed && posts.length === 0 ? (
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-8 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)] mx-auto" />
              </div>
            ) : missionPosts.length === 0 ? (
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn
                    ? 'No community short missions match right now.'
                    : 'Aucune mission courte publiée ne correspond à ces filtres.'}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {isEn
                    ? 'Publish a client need or offer your freelance profile so others can hire you, or search live online freelance platforms below.'
                    : 'Publiez votre profil freelance ou recherchez des missions en ligne ci-dessous.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {missionPosts.map((post) => {
                  const isOwn = post.ownerUid === currentUser.uid;
                  return (
                    <article
                      key={post.id}
                      className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--accent-text)]">
                              {kindLabel(post.kind)} · {post.category}
                            </p>
                            <h3 className="text-base font-bold text-[var(--text-primary)] mt-0.5">
                              {post.title}
                            </h3>
                          </div>
                        </div>

                        <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                          {post.authorName} · {post.remote ? (isEn ? 'Remote' : 'À distance') : post.locality}{' '}
                          · {post.budgetLabel} · {post.durationLabel}
                        </p>

                        <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                          {post.description}
                        </p>

                        {post.skills.length > 0 && (
                          <p className="text-xs text-[var(--text-secondary)]">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {isEn ? 'Skills:' : 'Compétences :'}{' '}
                            </span>
                            {post.skills.join(' · ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-hairline)]">
                        <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                          {post.applicationsCount} {isEn ? 'proposals' : 'propositions'}
                        </span>
                        {isOwn ? (
                          <span className="text-xs font-semibold text-[var(--text-secondary)]">
                            {isEn ? 'Your mission' : 'Votre annonce'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConnectTarget(post);
                              setConnectMessage('');
                              setConnectRate('');
                              setConnectAvailability(isEn ? 'Available immediately' : 'Disponible immédiatement');
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-all cursor-pointer whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {isEn ? 'Offer Services' : 'Proposer mes services'}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Live Web Search for Online Freelance Gigs */}
          <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)] inline-flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[var(--accent-text)]" />
                  {isEn
                    ? 'Online Remote Freelance Jobs (Live Web Search)'
                    : 'Jobs freelance en ligne à distance (Recherche Web IA)'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {isEn
                    ? 'Find real remote freelance missions matching your CV skills across verified freelance boards.'
                    : 'Trouvez des missions freelance à distance compatibles avec votre profil sur les plateformes en ligne.'}
                </p>
              </div>
            </div>

            <form onSubmit={handleSearchOnlineJobs} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={onlineQuery}
                onChange={(e) => setOnlineQuery(e.target.value)}
                placeholder={
                  isEn
                    ? 'e.g. Graphic design, React developer, Virtual assistant, Translation...'
                    : 'Ex : Rédaction web, Excel, Développement React, Montage vidéo, Assistanat...'
                }
                className="flex-1 min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
              />
              <button
                type="submit"
                disabled={isSearchingOnline}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                {isSearchingOnline ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                {isEn ? 'Search Online Gigs' : 'Chercher des missions en ligne'}
              </button>
            </form>

            {onlineError && (
              <p className="text-xs font-medium" style={{ color: 'var(--status-err)' }}>
                {onlineError}
              </p>
            )}

            {onlineJobs.length > 0 && (
              <div className="divide-y divide-[var(--border-hairline)]">
                {onlineJobs.map((job) => (
                  <div
                    key={job.id}
                    className="py-4 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-semibold text-[var(--accent-text)]">
                        {job.clientOrPlatform} · {job.source}
                      </p>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">{job.title}</h3>
                      <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                        {job.budgetLabel} · {job.durationLabel} ·{' '}
                        {job.remote ? (isEn ? 'Remote' : '100 % en ligne') : 'Hybride'}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {job.summary}
                      </p>
                      {job.skills.length > 0 && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          {job.skills.join(' · ')}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(job.applyUrl)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-90 rounded-xl transition-all cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {isEn ? 'Apply Online' : 'Postuler en ligne'}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {onlineLinks.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {onlineLinks.map((link, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void openExternalUrl(link.url)}
                    className="inline-flex items-center gap-1 text-[var(--accent-text)] hover:underline cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{link.title}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'talents' && (
        <div className="space-y-4">
          {talentPosts.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-8 text-center space-y-3">
              <Users className="w-7 h-7 text-[var(--accent-text)] mx-auto" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn
                  ? 'No freelance profiles published yet'
                  : 'Aucun profil freelance publié pour le moment'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setPostKind('talent_offer');
                  setCreateOpen(true);
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {isEn ? 'Publish My Freelance Services' : 'Publier mon profil freelance'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {talentPosts.map((post) => {
                const isOwn = post.ownerUid === currentUser.uid;
                return (
                  <article
                    key={post.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[var(--accent-text)]">
                        {post.category} · {post.availabilityLabel || (isEn ? 'Available' : 'Disponible')}
                      </p>
                      <h3 className="text-base font-bold text-[var(--text-primary)]">{post.title}</h3>
                      <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                        {post.authorName} · {post.remote ? (isEn ? 'Remote' : 'À distance') : post.locality}{' '}
                        · {post.budgetLabel}
                      </p>
                      <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                        {post.description}
                      </p>
                      {post.skills.length > 0 && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {isEn ? 'Skills:' : 'Compétences :'}{' '}
                          </span>
                          {post.skills.join(' · ')}
                        </p>
                      )}
                      {post.portfolioUrl && (
                        <button
                          type="button"
                          onClick={() => void openExternalUrl(post.portfolioUrl!)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Portfolio
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-hairline)]">
                      <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                        {post.applicationsCount} {isEn ? 'contacts' : 'mises en relation'}
                      </span>
                      {isOwn ? (
                        <span className="text-xs font-semibold text-[var(--text-secondary)]">
                          {isEn ? 'Your profile' : 'Votre profil'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setConnectTarget(post);
                            setConnectMessage('');
                            setConnectRate('');
                            setConnectAvailability('');
                          }}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-all cursor-pointer whitespace-nowrap"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          {isEn ? 'Contact / Hire' : 'Contacter / Confier mission'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'exchanges' && (
        <div className="space-y-6">
          {/* Received Proposals */}
          <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Incoming Requests on Your Posts' : 'Propositions reçues sur vos annonces'}
              <span className="ml-2 font-mono-tabular text-xs font-normal text-[var(--text-secondary)]">
                ({receivedProposals.length})
              </span>
            </h2>

            {receivedProposals.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                {isEn
                  ? 'No incoming proposals yet.'
                  : 'Aucune proposition reçue pour l’instant.'}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {receivedProposals.map((prop) => (
                  <div key={prop.id} className="py-4 first:pt-0 last:pb-0 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[var(--accent-text)]">
                          {prop.postTitle}
                        </p>
                        <p className="text-sm font-bold text-[var(--text-primary)]">
                          {prop.proposerName}
                          {prop.proposerHeadline ? ` · ${prop.proposerHeadline}` : ''}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                          {new Date(prop.createdAt).toLocaleString(isEn ? 'en-US' : 'fr-FR')}
                          {prop.proposedRate ? ` · ${prop.proposedRate}` : ''}
                          {prop.availability ? ` · ${prop.availability}` : ''}
                        </p>
                      </div>
                      <span
                        className="text-xs font-bold"
                        style={{ color: proposalStatusColor(prop.status) }}
                      >
                        {proposalStatusText(prop.status)}
                      </span>
                    </div>

                    <p className="text-sm text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl p-3">
                      {prop.message}
                    </p>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
                      {prop.proposerEmail && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          {prop.proposerEmail}
                        </span>
                      )}
                      {prop.proposerPhone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          {prop.proposerPhone}
                        </span>
                      )}
                      {prop.portfolioUrl && (
                        <button
                          type="button"
                          onClick={() => void openExternalUrl(prop.portfolioUrl!)}
                          className="inline-flex items-center gap-1 text-[var(--accent-text)] font-semibold hover:underline cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Portfolio
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={replyDrafts[prop.id] ?? prop.ownerReply ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [prop.id]: e.target.value }))
                        }
                        placeholder={
                          isEn
                            ? 'Optional reply message (e.g. WhatsApp/Call time)...'
                            : 'Réponse optionnelle (ex : créneau appel ou WhatsApp)...'
                        }
                        className="flex-1 min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                      />
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={updatingProposalId === prop.id}
                          onClick={() => void handleUpdateProposalStatus(prop.id, 'accepted')}
                          className="min-h-[36px] px-3 py-1 text-xs font-semibold text-white bg-[#28A745] hover:opacity-90 rounded-xl cursor-pointer"
                        >
                          {isEn ? 'Accept' : 'Accepter'}
                        </button>
                        <button
                          type="button"
                          disabled={updatingProposalId === prop.id}
                          onClick={() => void handleUpdateProposalStatus(prop.id, 'in_discussion')}
                          className="min-h-[36px] px-3 py-1 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl cursor-pointer"
                        >
                          {isEn ? 'Discuss' : 'Discuter'}
                        </button>
                        <button
                          type="button"
                          disabled={updatingProposalId === prop.id}
                          onClick={() => void handleUpdateProposalStatus(prop.id, 'declined')}
                          className="min-h-[36px] px-3 py-1 text-xs font-semibold text-[var(--text-secondary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                        >
                          {isEn ? 'Decline' : 'Décliner'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Sent Proposals */}
          <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Requests You Sent' : 'Mes propositions envoyées'}
              <span className="ml-2 font-mono-tabular text-xs font-normal text-[var(--text-secondary)]">
                ({sentProposals.length})
              </span>
            </h2>

            {sentProposals.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                {isEn ? 'You have not contacted anyone yet.' : 'Vous n’avez encore envoyé aucune proposition.'}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {sentProposals.map((prop) => (
                  <div key={prop.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[var(--text-primary)]">{prop.postTitle}</p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {prop.postOwnerName} ·{' '}
                          <span className="font-mono-tabular">
                            {new Date(prop.createdAt).toLocaleDateString(isEn ? 'en-US' : 'fr-FR')}
                          </span>
                        </p>
                      </div>
                      <span
                        className="text-xs font-bold"
                        style={{ color: proposalStatusColor(prop.status) }}
                      >
                        {proposalStatusText(prop.status)}
                      </span>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)]">{prop.message}</p>

                    {prop.ownerReply && (
                      <p className="text-xs text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl p-2.5">
                        <span className="font-semibold">{isEn ? 'Reply:' : 'Réponse :'} </span>
                        {prop.ownerReply}
                      </p>
                    )}

                    {(prop.postOwnerEmail || prop.postOwnerPhone) && (
                      <div
                        className="p-3 rounded-xl border border-[var(--border-hairline)] flex flex-wrap items-center gap-4 text-xs font-medium"
                        style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
                      >
                        <span className="inline-flex items-center gap-1 font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isEn ? 'Unlocked Contacts:' : 'Coordonnées partagées :'}
                        </span>
                        {prop.postOwnerEmail && <span>{prop.postOwnerEmail}</span>}
                        {prop.postOwnerPhone && <span>{prop.postOwnerPhone}</span>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* My Published Posts */}
          <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'My Published Freelance Posts' : 'Mes annonces publiées'}
              <span className="ml-2 font-mono-tabular text-xs font-normal text-[var(--text-secondary)]">
                ({myPosts.length})
              </span>
            </h2>

            {myPosts.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                {isEn
                  ? 'Publish a profile or short mission to start receiving contacts.'
                  : 'Publiez votre profil freelance ou une mission courte pour apparaître ici.'}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {myPosts.map((post) => (
                  <div
                    key={post.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--accent-text)]">
                        {kindLabel(post.kind)} · {post.status === 'open' ? (isEn ? 'Open' : 'Active') : post.status === 'paused' ? (isEn ? 'Paused' : 'En pause') : (isEn ? 'Closed' : 'Clôturée')}
                      </p>
                      <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {post.title}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                        {post.budgetLabel} · {post.applicationsCount} {isEn ? 'responses' : 'réponses'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {post.status === 'open' ? (
                        <button
                          type="button"
                          onClick={() => void handleTogglePostStatus(post, 'paused')}
                          className="min-h-[34px] px-3 py-1 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                        >
                          {isEn ? 'Pause' : 'Mettre en pause'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleTogglePostStatus(post, 'open')}
                          className="min-h-[34px] px-3 py-1 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl cursor-pointer"
                        >
                          {isEn ? 'Reopen' : 'Réactiver'}
                        </button>
                      )}

                      {confirmDeletePostId === post.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeletePost(post.id)}
                            className="min-h-[34px] px-3 py-1 text-xs font-semibold text-white bg-[#D92D20] rounded-xl cursor-pointer"
                          >
                            {isEn ? 'Confirm' : 'Confirmer'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePostId(null)}
                            className="min-h-[34px] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
                          >
                            {isEn ? 'Cancel' : 'Annuler'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePostId(post.id)}
                          aria-label={isEn ? 'Delete post' : 'Supprimer'}
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[var(--status-err)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Create Post Modal */}
      {createOpen && (
        <div
          onClick={() => setCreateOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[90dvh] overflow-y-auto bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-[var(--text-primary)]">
                {isEn ? 'Publish Freelance Profile or Mission' : 'Publier un profil ou une mission'}
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-[var(--bg-grouped)] inline-flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePost} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    {
                      id: 'talent_offer' as const,
                      label: isEn ? 'Offer My Skills' : 'Proposer mes services',
                    },
                    {
                      id: 'client_mission' as const,
                      label: isEn ? 'Client Short Task' : 'Chercher un freelance',
                    },
                    {
                      id: 'recruiter_gig' as const,
                      label: isEn ? 'Recruiter Mission' : 'Mission recruteur',
                    },
                  ] as const
                ).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => setPostKind(k.id)}
                    className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                      postKind === k.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>

              {activeStructuredCv && postKind === 'talent_offer' && (
                <button
                  type="button"
                  onClick={handlePrefillFromCv}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl cursor-pointer"
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  {isEn ? 'Prefill from my active CV' : 'Pré-remplir depuis mon CV actif'}
                </button>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder={
                    postKind === 'talent_offer'
                      ? isEn
                        ? 'Title (e.g. Excel & Accounting Freelancer)'
                        : 'Titre (ex : Freelance Excel, Design ou Rédaction)'
                      : isEn
                        ? 'Mission title (e.g. Need 3-day logo & flyer)'
                        : 'Titre mission (ex : Besoin montage vidéo 48h)'
                  }
                  className="sm:col-span-2 min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                />

                <select
                  value={postCategory}
                  onChange={(e) => setPostCategory(e.target.value)}
                  className="min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={postBudget}
                  onChange={(e) => setPostBudget(e.target.value)}
                  placeholder={
                    isEn ? 'Rate / Budget (e.g. $25/task)' : 'Tarif / Budget (ex : 25 000 FCFA / 40 $)'
                  }
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                />

                <input
                  type="text"
                  value={postDuration}
                  onChange={(e) => setPostDuration(e.target.value)}
                  placeholder={isEn ? 'Duration (e.g. 1 week)' : 'Durée / Délai (ex : 3 jours)'}
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                />

                <input
                  type="text"
                  value={postLocality}
                  onChange={(e) => setPostLocality(e.target.value)}
                  placeholder={isEn ? 'City / Country' : 'Ville / Pays'}
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                />
              </div>

              <textarea
                rows={4}
                required
                value={postDescription}
                onChange={(e) => setPostDescription(e.target.value)}
                placeholder={
                  postKind === 'talent_offer'
                    ? isEn
                      ? 'Describe what services you can deliver quickly, tools you use, and results...'
                      : 'Décrivez concrètement ce que vous savez faire, vos outils et comment vous pouvez aider dès aujourd’hui...'
                    : isEn
                      ? 'Describe the deliverable, deadline, and expectations...'
                      : 'Décrivez la tâche attendue, les livrables et les délais...'
                }
                className="w-full p-3 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl resize-y"
              />

              <input
                type="text"
                value={postSkills}
                onChange={(e) => setPostSkills(e.target.value)}
                placeholder={
                  isEn ? 'Skills (comma separated)' : 'Compétences (séparées par virgule)'
                }
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <input
                  type="url"
                  value={postPortfolioUrl}
                  onChange={(e) => setPostPortfolioUrl(e.target.value)}
                  placeholder={
                    isEn ? 'Portfolio / LinkedIn URL (optional)' : 'Lien Portfolio / LinkedIn (optionnel)'
                  }
                  className="min-h-[40px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                />
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={postRemote}
                    onChange={(e) => setPostRemote(e.target.checked)}
                    className="w-4 h-4 accent-[var(--accent)] rounded"
                  />
                  {isEn ? 'Remote / Online friendly' : 'Réalisable 100 % en ligne (à distance)'}
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPost}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl cursor-pointer"
                >
                  {isSubmittingPost ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  {isEn ? 'Publish Now' : 'Publier sur EVOLYS'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Connect / Send Proposal Modal */}
      {connectTarget && (
        <div
          onClick={() => setConnectTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[var(--accent-text)]">
                  {connectTarget.authorName}
                </p>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {connectTarget.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConnectTarget(null)}
                className="w-8 h-8 rounded-full bg-[var(--bg-grouped)] inline-flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendProposal} className="space-y-3">
              <textarea
                rows={4}
                required
                value={connectMessage}
                onChange={(e) => setConnectMessage(e.target.value)}
                placeholder={
                  connectTarget.kind === 'talent_offer'
                    ? isEn
                      ? 'Describe the mission or collaboration you want to propose...'
                      : 'Décrivez la mission ou la collaboration que vous proposez...'
                    : isEn
                      ? 'Explain how you will complete this mission and your relevant experience...'
                      : 'Expliquez comment vous pouvez réaliser cette mission et vos atouts...'
                }
                className="w-full p-3 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={connectRate}
                  onChange={(e) => setConnectRate(e.target.value)}
                  placeholder={isEn ? 'Proposed rate (optional)' : 'Tarif proposé (optionnel)'}
                  className="min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                />
                <input
                  type="text"
                  value={connectAvailability}
                  onChange={(e) => setConnectAvailability(e.target.value)}
                  placeholder={isEn ? 'Availability (e.g. Today)' : 'Disponibilité (ex : Dès aujourd’hui)'}
                  className="min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                />
              </div>
              <input
                type="url"
                value={connectPortfolio}
                onChange={(e) => setConnectPortfolio(e.target.value)}
                placeholder={isEn ? 'Portfolio / Work sample URL (optional)' : 'Lien portfolio ou réalisation (optionnel)'}
                className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConnectTarget(null)}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={isSendingProposal}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl cursor-pointer"
                >
                  {isSendingProposal ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  {isEn ? 'Send Request' : 'Envoyer la proposition'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
