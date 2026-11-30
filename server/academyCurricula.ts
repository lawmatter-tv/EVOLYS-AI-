export interface CuratedQuizItem {
  id: string;
  type:
    | 'mcq'
    | 'scenario'
    | 'error_spotting'
    | 'best_step'
    | 'true_false'
    | 'fill_blank'
    | 'order_steps';
  prompt: string;
  snippet?: string;
  options: string[];
  correctIndex: number;
  orderedItems?: string[];
  hint: string;
  explanation: string;
}

export interface CuratedDaySeed {
  day: number;
  unitOrder: number;
  unitTitle: string;
  unitDescription: string;
  title: string;
  durationMin: number;
  xpReward: number;
  objective: string;
  conceptSummary: string;
  example: string;
  keyTakeaways: string[];
  practicalDrill: string;
  recap: string;
  questions: CuratedQuizItem[];
}

const mkQ = (
  id: string,
  type: CuratedQuizItem['type'],
  prompt: string,
  options: string[],
  correctIndex: number,
  hint: string,
  explanation: string,
  extra?: { snippet?: string; orderedItems?: string[] }
): CuratedQuizItem => ({
  id,
  type,
  prompt,
  options,
  correctIndex,
  hint,
  explanation,
  ...(extra?.snippet ? { snippet: extra.snippet } : {}),
  ...(extra?.orderedItems ? { orderedItems: extra.orderedItems } : {}),
});

export function buildFlagshipDomainDaysFr(params: {
  domain: 'design' | 'code' | 'speaking' | 'video' | 'marketing';
  unit1Title: string;
  unit1Desc: string;
  unit2Title: string;
  unit2Desc: string;
}): CuratedDaySeed[] {
  const { domain, unit1Title, unit1Desc, unit2Title, unit2Desc } = params;

  if (domain === 'design') {
    return [
      {
        day: 1,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Hiérarchie visuelle : guider l’œil en 3 secondes',
        durationMin: 8,
        xpReward: 30,
        objective: 'Structurer n’importe quel écran ou affiche en 3 niveaux de lecture clairs (Titre → Info clé → Action).',
        conceptSummary:
          'Un bon design ne sert pas d’abord à « faire joli », il sert à faire comprendre sans effort.\nSi tous les textes ont la même taille et la même couleur, l’utilisateur ne sait pas par où commencer.\n\nApplique la règle des 3 niveaux :\n1. Niveau 1 (Accroche) : titre fort, plus grand (24–36 px) et gras.\n2. Niveau 2 (Soutien) : sous-titre ou chiffre clé lisible.\n3. Niveau 3 (Action) : un seul bouton principal bien contrasté.',
        example:
          'Exemple Avant → Après sur une carte tarif :\n• Avant : Titre 14 px, Prix 14 px, description 14 px, 3 boutons gris.\n• Après : Titre 20 px gras, Prix 32 px mis en avant, 3 puces courtes et 1 seul bouton vert plein.',
        keyTakeaways: [
          'Si tout est mis en avant, plus rien ne ressort.',
          'Crée un vrai écart de taille (au moins x1,5) entre le titre et le texte courant.',
          'Un seul bouton principal par écran ou par carte.',
        ],
        practicalDrill:
          'Prends une fiche produit ou une affiche existante et réduis tous les éléments secondaires pour ne laisser qu’un Titre fort, une preuve et un bouton d’action.',
        recap: 'Hiérarchie = Taille + Poids + Contraste + un seul appel à l’action prioritaire.',
        questions: [
          mkQ(
            'des1_q1',
            'error_spotting',
            'Sur une page d’accueil, le titre fait 18 px, les descriptions font 16 px et il y a 4 boutons rouges côte à côte. Quel est le défaut principal ?',
            [
              'Absence de hiérarchie visuelle et trop d’actions concurrentes',
              'La police est trop moderne',
              'Il manque une ombre portée bleue',
              'Les images doivent toujours être carrées',
            ],
            0,
            'Indice : regarde l’écart de taille et le nombre de boutons prioritaires.',
            'Exact ! Sans écart net entre niveaux ni action prioritaire unique, l’œil hésite et quitte la page.'
          ),
          mkQ(
            'des1_q2',
            'fill_blank',
            'Complète la règle de contraste d’échelle typographique pour qu’un titre se détache nettement du texte courant :',
            ['1,5', '0,8', '1,05', '5,0'],
            0,
            'Indice : un écart inférieur à 20 % est à peine perceptible à l’œil.',
            'Parfait ! Un ratio minimal d’environ x1,5 entre corps de texte (16 px) et titre (24 px+) crée une hiérarchie immédiate.',
            { snippet: 'Taille du Titre >= Taille du texte × ___' }
          ),
          mkQ(
            'des1_q3',
            'order_steps',
            'Remets dans l’ordre logique de lecture les 3 niveaux d’une carte produit réussie :',
            [
              'Titre court et bénéfice principal',
              'Preuve ou tarif clair',
              'Bouton d’action unique bien visible',
            ],
            0,
            'Indice : on capte l’attention, on rassure avec l’info clé, puis on invite au clic.',
            'Bravo ! Accroche → Valeur/Prix → Action guide naturellement la décision.',
            {
              orderedItems: [
                'Titre court et bénéfice principal',
                'Preuve ou tarif clair',
                'Bouton d’action unique bien visible',
              ],
            }
          ),
          mkQ(
            'des1_q4',
            'true_false',
            'Vrai ou faux : Mettre tous les mots clés en gras et en couleur améliore la lisibilité.',
            [
              'Faux — l’excès de gras annule l’effet de contraste et fatigue la lecture',
              'Vrai — plus il y a de couleurs vives, plus on lit vite',
            ],
            0,
            'Indice : ce qui met un mot en valeur, c’est le calme visuel autour de lui.',
            'Exact ! Réserve le gras et la couleur d’accent aux 10 % d’informations vraiment décisives.'
          ),
        ],
      },
      {
        day: 2,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Grille 8 px, alignements et respiration (espaces blancs)',
        durationMin: 8,
        xpReward: 35,
        objective: 'Utiliser des espacements réguliers multiples de 8 px et aligner tous les blocs sur une grille invisible.',
        conceptSummary:
          'Ce qui distingue immédiatement un design amateur d’une interface pro, c’est l’alignement et l’espace vide.\nAu lieu de placer tes espacements au hasard (11 px ici, 17 px là), utilise la règle du multiple de 8 px : 8 px (serré), 16 px (standard), 24 px (entre blocs), 32–48 px (entre sections).\n\nL’espace autour d’un bloc (marge interne) doit toujours être supérieur ou égal à l’espace entre les éléments à l’intérieur : c’est la loi de proximité.',
        example:
          'Exemple concret :\n• Carte bien réglée : padding 24 px autour, 8 px entre titre et sous-titre, 16 px avant le bouton.\n• Résultat : l’œil comprend immédiatement que le titre et son sous-titre forment un groupe.',
        keyTakeaways: [
          'Travaille avec l’échelle 8 / 16 / 24 / 32 / 48 px.',
          'Aligne toujours le bord gauche des textes sur une même ligne verticale.',
          'L’espace vide n’est pas du vide perdu : il rend le contenu lisible.',
        ],
        practicalDrill:
          'Ouvre Figma ou Canva, crée une carte de présentation et cale tous ses écarts sur 8 px, 16 px et 24 px avec un alignement gauche strict.',
        recap: 'Grille 8 px + alignement strict + loi de proximité = rendu net sans surcharge.',
        questions: [
          mkQ(
            'des2_q1',
            'fill_blank',
            'Complète l’échelle d’espacements standard utilisée en UI Design (règle du 8 px) :',
            ['24 px', '19 px', '13 px', '27 px'],
            0,
            'Indice : chaque palier est un multiple exact de 8.',
            'Exact ! 8 → 16 → 24 → 32 px maintient un rythme visuel parfaitement régulier.',
            { snippet: '8 px → 16 px → ___ → 32 px' }
          ),
          mkQ(
            'des2_q2',
            'scenario',
            'Dans un formulaire, l’étiquette « Email » est plus proche du champ précédent que du champ Email situé en dessous. Quel principe est violé ?',
            [
              'La loi de proximité : un label doit être plus proche de son propre champ que des autres',
              'La règle du mode sombre',
              'La saturation des couleurs',
              'La résolution d’exportation',
            ],
            0,
            'Indice : l’utilisateur associe visuellement ce qui est proche.',
            'Bravo ! Rapprocher l’étiquette de son champ (4–8 px) et espacer les groupes (16–20 px) élimine toute confusion.'
          ),
          mkQ(
            'des2_q3',
            'mcq',
            'Pourquoi les interfaces pros évitent-elles de tout centrer sur une fiche détaillée ?',
            [
              'L’alignement à gauche crée une ligne de lecture rapide et régulière pour l’œil',
              'Le texte centré ne s’affiche pas sur mobile',
              'Aligner à gauche réduit la taille du fichier',
              'Les navigateurs interdisent le centrage',
            ],
            0,
            'Indice : en lecture occidentale, l’œil revient toujours chercher le même bord gauche.',
            'Exact ! Garde le centrage pour de très courts titres héroïques et aligne les listes/paragraphes à gauche.'
          ),
          mkQ(
            'des2_q4',
            'true_false',
            'Vrai ou faux : Coller les textes tout près des bordures d’une carte donne l’impression que la carte est plus grande.',
            [
              'Faux — cela étouffe le texte et donne un rendu amateur ; un padding de 20–24 px valorise la carte',
              'Vrai — moins il y a de marges, plus l’écran paraît luxueux',
            ],
            0,
            'Indice : pense aux pages d’un beau magazine ou d’une boutique haut de gamme.',
            'Exact ! Des marges intérieures généreuses donnent immédiatement une allure soignée et respirante.'
          ),
        ],
      },
      {
        day: 3,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Couleurs (60-30-10) & Contraste lisible (WCAG)',
        durationMin: 8,
        xpReward: 40,
        objective: 'Composer une palette équilibrée sans arc-en-ciel et vérifier un contraste texte/fond supérieur à 4.5:1.',
        conceptSummary:
          'Choisir 6 couleurs différentes casse l’identité d’une marque. Utilise la règle d’architecture 60-30-10 :\n• 60 % couleur dominante neutre (fond blanc cassé, beige clair ou gris très doux).\n• 30 % couleur secondaire de structure (surfaces, cartes, texte foncé).\n• 10 % couleur d’accent forte réservée aux boutons d’action et indicateurs clés.\n\nVérifie toujours le contraste : un texte gris clair sur fond blanc est illisible sur téléphone au soleil. Vise un ratio d’au moins 4.5:1 (texte normal).',
        example:
          'Palette EVOLYS :\n• 60 % fond épuré (#F7F9F7)\n• 30 % texte ardoise foncé (#0F172A) & cartes (#FFFFFF)\n• 10 % vert forêt profond (#0A4D30) uniquement sur les boutons clés et progrès.',
        keyTakeaways: [
          'Règle 60-30-10 : 60 % neutre, 30 % structure, 10 % accent.',
          'Ratio minimal texte normal : 4.5:1 (3:1 pour grands titres).',
          'Ne jamais utiliser la couleur seule pour transmettre une alerte (ajoute icône ou libellé).',
        ],
        practicalDrill:
          'Choisis une affiche ou maquette existante, ramène-la à 1 fond neutre, 1 couleur de texte foncé et 1 seule couleur d’accent sur les boutons.',
        recap: '60-30-10 + contraste >= 4.5:1 = palette élégante, accessible et mémorable.',
        questions: [
          mkQ(
            'des3_q1',
            'fill_blank',
            'Dans la règle 60-30-10, quelle part du visuel doit occuper la couleur d’accent vive (boutons, repères clés) ?',
            ['10 %', '60 %', '45 %', '80 %'],
            0,
            'Indice : plus une couleur vive est rare, plus elle attire l’attention.',
            'Exact ! Garder la couleur d’accent à ~10 % rend chaque bouton immédiatement cliquable.' ,
            { snippet: '60 % fond neutre + 30 % structure + ___ couleur d’accent' }
          ),
          mkQ(
            'des3_q2',
            'error_spotting',
            'Un bouton vert pomme fluo contient un texte blanc fin. Pourquoi est-ce difficile à lire sur mobile ?',
            [
              'Le contraste lumineux entre vert fluo et blanc est trop faible (sous 4.5:1)',
              'Le vert ne s’affiche pas sur Android',
              'Il faudrait écrire tout en majuscules de 8 px',
              'Les boutons doivent toujours être noirs',
            ],
            0,
            'Indice : le vert clair est lumineux, donc du texte blanc dessus manque de contraste.',
            'Exact ! Sur un bouton clair, utilise du texte sombre, ou assombris le vert (#0A4D30) pour garder du texte blanc net.'
          ),
          mkQ(
            'des3_q3',
            'mcq',
            'Quel est le ratio de contraste minimum recommandé (norme WCAG AA) pour un paragraphe normal ?',
            ['4.5 : 1', '1.2 : 1', '2.0 : 1', '15 : 1'],
            0,
            'Indice : 3:1 suffit pour les très gros titres, mais le texte normal demande plus.',
            'Bravo ! 4.5:1 garantit une lecture confortable pour tout le monde, même en extérieur.'
          ),
          mkQ(
            'des3_q4',
            'true_false',
            'Vrai ou faux : En mode sombre (Dark Mode), il vaut mieux éviter le noir pur #000000 combiné au blanc pur #FFFFFF trop agressif.',
            [
              'Vrai — un gris/ardoise très foncé (#0F172A) et un blanc adouci évitent l’éblouissement',
              'Faux — seul le #000000 absolu est professionnel',
            ],
            0,
            'Indice : le contraste extrême 21:1 sur écran OLED fatigue les yeux en lecture longue.',
            'Exact ! Les meilleurs thèmes sombres utilisent des surfaces ardoise nuancées pour garder du relief.'
          ),
        ],
      },
      {
        day: 4,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Typographie : associer 2 polices sans jamais surcharger',
        durationMin: 8,
        xpReward: 40,
        objective: 'Maîtriser les couples typographiques (Titres + Texte) et la hauteur de ligne pour une lecture fluide.',
        conceptSummary:
          'Règle d’or : jamais plus de 2 familles de polices dans un même projet.\n1. Une police expressive et géométrique pour les Titres (ex : Outfit ou Space Grotesk).\n2. Une police ultra lisible et neutre pour les paragraphes et formulaires (ex : Manrope ou Inter).\n\nRéglage crucial souvent oublié : l’interligne (line-height). Un paragraphe serré à 1.0 étouffe le lecteur ; règle l’interligne des paragraphes entre 1.45 et 1.6, et limite la largeur des lignes entre 50 et 75 caractères.',
        example:
          'Duo propre :\n• Titre : Outfit SemiBold (28 px, line-height 1.2, letter-spacing -0.02em)\n• Corps : Manrope Regular (15 px, line-height 1.55)\n• Chiffres : tabular-nums pour aligner parfaitement tableaux et prix.',
        keyTakeaways: [
          'Maximum 2 polices : 1 pour les titres, 1 pour le texte courant.',
          'Line-height du texte : 1.45 à 1.6 ; titres : 1.15 à 1.25.',
          'Évite les lignes de texte qui traversent tout l’écran sur PC (max ~68ch).',
        ],
        practicalDrill:
          'Crée un bloc article avec Titre 28 px (interligne 1.2), Sous-titre 16 px et Paragraphe 15 px (interligne 1.55, largeur max 620 px).',
        recap: '2 polices max + interligne 1.5 + colonnes max 70 caractères = confort de lecture maximal.',
        questions: [
          mkQ(
            'des4_q1',
            'fill_blank',
            'Quel interligne (line-height) donne la meilleure aisance de lecture à un paragraphe de 15 px ?',
            ['1.5', '0.9', '1.05', '3.2'],
            0,
            'Indice : ni collé (1.0), ni trop éclaté (3.0).',
            'Exact ! Entre 1.45 et 1.6, l’œil passe d’une ligne à la suivante sans jamais se tromper de ligne.',
            { snippet: 'font-size: 15px; line-height: ___;' }
          ),
          mkQ(
            'des4_q2',
            'mcq',
            'À quoi sert l’option typographique « tabular-nums » sur un tableau de prix ou un chronomètre ?',
            [
              'À donner la même largeur à tous les chiffres (0 à 9) pour qu’ils restent alignés verticalement',
              'À transformer automatiquement les chiffres en lettres',
              'À ajouter des bordures rouges autour des prix',
              'À réduire la taille du fichier',
            ],
            0,
            'Indice : sans elle, le « 1 » est plus étroit que le « 8 » et les totaux dansent.',
            'Bravo ! Les chiffres tabulaires gardent les colonnes financières parfaitement droites.'
          ),
          mkQ(
            'des4_q3',
            'error_spotting',
            'Sur un écran PC large (1440 px), un texte court s’étire d’un bord à l’autre de la fenêtre. Pourquoi est-ce fatigant à lire ?',
            [
              'Au-delà de ~75 caractères par ligne, l’œil perd la trace du début de la ligne suivante',
              'Le texte large ralentit la carte graphique',
              'Les mots deviennent plus grands à droite',
              'Cela empêche le défilement vertical',
            ],
            0,
            'Indice : pense à la largeur des colonnes d’un journal ou d’un livre.',
            'Exact ! Encapsule toujours tes paragraphes dans un conteneur max ~65ch (600–680 px).'
          ),
          mkQ(
            'des4_q4',
            'true_false',
            'Vrai ou faux : Utiliser une seule police bien hiérarchisée par graisses (Regular, SemiBold, Bold) suffit souvent pour toute une application.',
            [
              'Vrai — jouer sur la taille et la graisse d’une bonne famille évite toute faute de goût',
              'Faux — il faut au moins 4 polices par écran',
            ],
            0,
            'Indice : la cohérence bat toujours la dispersion.',
            'Exact ! Une ou deux polices maximum suffisent largement pour un rendu éditorial net.'
          ),
        ],
      },
      {
        day: 5,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Composants réutilisables & Design Mobile-First',
        durationMin: 9,
        xpReward: 45,
        objective: 'Concevoir d’abord pour l’écran étroit (375 px) puis adapter proprement vers la tablette et le bureau.',
        conceptSummary:
          'Plus de 70 % des utilisateurs ouvrent les services numériques sur téléphone.\nSi tu conçois d’abord sur un grand écran et tentes ensuite de tout « compresser » sur mobile, les boutons débordent et deviennent impossibles à toucher.\n\nApplique 3 règles Mobile-First :\n1. Zone tactile minimale d’un bouton : 44 × 44 px.\n2. Empile les colonnes verticalement sur mobile (1 colonne), puis passe en 2 ou 3 colonnes sur grand écran.\n3. Crée des composants réutilisables (Carte, Bouton, Champ) pour modifier un style une seule fois et mettre à jour partout.',
        example:
          'Grille responsive propre :\n• Mobile (375 px) : 1 colonne, boutons pleine largeur (min-h 44 px).\n• Tablette (768 px) : 2 colonnes.\n• PC (1280 px) : 3 colonnes avec max-width centré.',
        keyTakeaways: [
          'Boutons et icônes cliquables : minimum 44 px de hauteur sur tactile.',
          'Toujours tester sa maquette à 375 px de large avant de valider.',
          'Réutilise les mêmes états (normal, survol, erreur, chargement) partout.',
        ],
        practicalDrill:
          'Transforme une rangée de 3 cartes PC en disposition mobile 375 px sans aucun défilement horizontal ni bouton plus petit que 44 px.',
        recap: '44 px tactile + 1 colonne mobile → grille multi-colonnes PC = zéro cassure sur Android, iOS et Desktop.',
        questions: [
          mkQ(
            'des5_q1',
            'fill_blank',
            'Quelle hauteur minimale (en pixels) garantit qu’un bouton reste confortable à toucher du pouce sur Android et iPhone ?',
            ['44 px', '18 px', '24 px', '96 px'],
            0,
            'Indice : c’est la recommandation universelle d’accessibilité tactile Apple & Google.',
            'Exact ! 44 px minimum évite les clics ratés sur les petits écrans.',
            { snippet: 'min-height: ___; /* zone tactile confortable */' }
          ),
          mkQ(
            'des5_q2',
            'order_steps',
            'Ordonne la bonne séquence de conception d’un écran multi-supports :',
            [
              'Valider la lecture sur mobile (375 px, 1 colonne)',
              'Déployer en grille 2–3 colonnes sur tablette et PC',
              'Vérifier l’absence de défilement horizontal et les contrastes',
            ],
            0,
            'Indice : partir du plus petit écran force à prioriser l’essentiel.',
            'Bravo ! Concevoir Mobile-First garantit une interface fluide partout.',
            {
              orderedItems: [
                'Valider la lecture sur mobile (375 px, 1 colonne)',
                'Déployer en grille 2–3 colonnes sur tablette et PC',
                'Vérifier l’absence de défilement horizontal et les contrastes',
              ],
            }
          ),
          mkQ(
            'des5_q3',
            'mcq',
            'Quel est l’avantage concret des Composants réutilisables dans Figma ou en code ?',
            [
              'Corriger le bouton maître met instantanément à jour tous les écrans du projet',
              'Ils empêchent l’export en image',
              'Ils suppriment la couleur d’accent',
              'Ils fonctionnent uniquement hors ligne',
            ],
            0,
            'Indice : edit once, update everywhere.',
            'Exact ! C’est la clé pour maintenir une app propre même quand elle atteint 30 écrans.'
          ),
          mkQ(
            'des5_q4',
            'true_false',
            'Vrai ou faux : Un effet de survol (hover) suffit à expliquer une action sur téléphone.',
            [
              'Faux — sur tactile il n’y a pas de souris qui survole ; l’action doit être visible d’emblée',
              'Vrai — tout le monde utilise une souris sur smartphone',
            ],
            0,
            'Indice : sur écran tactile, on appuie directement.',
            'Exact ! Ne cache jamais une information ou un bouton essentiel uniquement derrière un :hover.'
          ),
        ],
      },
      {
        day: 6,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Mini-projet : Auditer et livrer une page produit irréprochable',
        durationMin: 10,
        xpReward: 60,
        objective: 'Assembler hiérarchie, grille 8 px, palette 60-30-10 et contrôle responsive pour livrer une interface complète.',
        conceptSummary:
          'Avant de livrer une maquette ou un écran à un client ou une équipe de développement, réalise toujours l’audit en 5 points :\n1. Message compris en moins de 3 secondes (Titre + Bénéfice + 1 CTA).\n2. Alignement parfait sur grille + rythme 8/16/24 px respecté.\n3. Contraste vérifié (>= 4.5:1) sur tous les boutons et libellés.\n4. États prévus : vide, chargement, erreur et succès.\n5. Lisibilité testée sur mobile (375 px) et bureau.',
        example:
          'Checklist finale avant export : aucune ligne coupée, zéro texte gris illisible, espacements réguliers et appel à l’action unique bien détaché.',
        keyTakeaways: [
          'Toujours concevoir aussi l’état vide et le message d’erreur (pas seulement l’écran idéal).',
          'Vérifier les 3 secondes de compréhension sur un œil neuf.',
          'Exporter des visuels propres (2x PNG/WebP ou SVG net pour les icônes).',
        ],
        practicalDrill:
          'Prends ta page ou affiche complète et passe-la au crible des 5 points d’audit jusqu’à obtenir zéro défaut de contraste ni d’alignement.',
        recap: 'Hiérarchie + Grille 8 px + 60-30-10 + Mobile-First = niveau Designer Produit opérationnel.',
        questions: [
          mkQ(
            'des6_q1',
            'best_step',
            'Un écran parfait fonctionne quand tout va bien, mais que faut-il aussi concevoir pour qu’une vraie application soit professionnelle ?',
            [
              'Les états d’erreur, de chargement et d’écran vide (quand aucune donnée n’existe encore)',
              'Uniquement l’animation du logo d’ouverture',
              'Dix variantes de la même ombre portée',
              'Une police différente pour chaque jour de la semaine',
            ],
            0,
            'Indice : que voit un nouvel utilisateur la toute première fois ?',
            'Exact ! Soigner les états vides, chargements et erreurs distingue un vrai produit d’une maquette figée.'
          ),
          mkQ(
            'des6_q2',
            'scenario',
            'Tu présentes ton écran à quelqu’un pendant 3 secondes puis tu le caches. Il ne se souvient pas de ce que fait le produit. Que corriger en premier ?',
            [
              'Simplifier le titre principal et supprimer les éléments visuels qui dispersent l’attention',
              'Réduire encore la taille de la police',
              'Ajouter trois bandeaux clignotants',
              'Passer le fond en vert vif',
            ],
            0,
            'Indice : le test des 3 secondes mesure la clarté immédiate du titre et de l’action.',
            'Bravo ! Si on ne comprend pas en 3 secondes, c’est qu’il faut épurer et renforcer la hiérarchie.'
          ),
          mkQ(
            'des6_q3',
            'mcq',
            'Quel format vectoriel garantit des icônes et logos parfaitement nets sur n’importe quel écran (Retina, 4K, mobile) ?',
            ['SVG', 'BMP', 'GIF basse résolution', 'TXT'],
            0,
            'Indice : c’est un format mathématique qui s’agrandit sans jamais pixeliser.',
            'Exact ! Le SVG reste ultra net à toutes les tailles et pèse quelques kilo-octets.'
          ),
          mkQ(
            'des6_q4',
            'true_false',
            'Vrai ou faux : Enlever les décorations inutiles améliore presque toujours l’efficacité d’un design.',
            [
              'Vrai — la perfection est atteinte quand il n’y a plus rien à retirer sans perdre de clarté',
              'Faux — il faut remplir chaque centimètre carré de l’écran',
            ],
            0,
            'Indice : moins de bruit visuel = plus de poids sur ce qui compte.',
            'Exact ! Épurer pour mieux mettre en valeur l’essentiel est le cœur du design moderne.'
          ),
        ],
      },
    ];
  }

  if (domain === 'code') {
    return [
      {
        day: 1,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Variables, types de données et garde-fous de départ',
        durationMin: 8,
        xpReward: 30,
        objective: 'Manipuler nombres, chaînes de texte et booléens sans provoquer de bugs silencieux.',
        conceptSummary:
          'En programmation, presque tous les bugs débutants viennent d’une confusion entre les types de données :\n• Nombre (number) : `15000` → permet de faire des calculs.\n• Texte (string) : `"15000"` → si on fait `"15000" + 500`, le code colle les textes (`"15000500"`) au lieu d’additionner !\n• Booléen (boolean) : `true` ou `false` → sert aux décisions.\n\nUtilise `const` par défaut (valeur fixe) et `let` uniquement quand une valeur doit changer.',
        example:
          'Exemple concret :\n```js\nconst prix = Number("1500");\nconst qte = 2;\nconst total = prix * qte; // 3000 (et non NaN)\n```',
        keyTakeaways: [
          'Préfère const à let tant qu’une variable n’est pas réassignée.',
          'Convertis toujours les entrées texte d’utilisateur avec Number() avant un calcul.',
          'Distingue bien `"10"` (texte) et `10` (nombre).',
        ],
        practicalDrill:
          'Écris 4 lignes qui prennent un prix sous forme de texte `"2500"`, le convertissent en nombre, appliquent 10 % de remise et affichent le résultat.',
        recap: 'const/let + typage propre = zéro concaténation accidentelle.',
        questions: [
          mkQ(
            'cod1_q1',
            'error_spotting',
            'En JavaScript, que renvoie `"100" + 50` si on oublie de convertir `"100"` en nombre ?',
            ['"10050" (le texte est collé au lieu d’être additionné)', '150', '5000', 'Une erreur système immédiate'],
            0,
            'Indice : le signe + entre un texte et un nombre colle les deux morceaux.',
            'Exact ! Il faut d’abord écrire `Number("100") + 50` pour obtenir `150`.'
          ),
          mkQ(
            'cod1_q2',
            'fill_blank',
            'Complète la fonction sécurisée pour éviter toute erreur si la quantité est nulle ou négative :',
            ['<=', '===', '+', '!='],
            0,
            'Indice : on veut bloquer 0 et tous les nombres négatifs (< 0).',
            'Parfait ! `if (qte <= 0) return 0;` protège le calcul contre les valeurs nulles ou négatives.',
            { snippet: 'function calcTotal(prix, qte) {\n  if (qte ___ 0) return 0;\n  return prix * qte;\n}' }
          ),
          mkQ(
            'cod1_q3',
            'mcq',
            'Quel mot-clé déclare une variable qui ne doit pas être réassignée ailleurs dans la fonction ?',
            ['const', 'var', 'mut', 'loop'],
            0,
            'Indice : c’est l’abréviation de « constante ».',
            'Exact ! `const` protège contre les réaffectations accidentelles et rend le code plus clair.'
          ),
          mkQ(
            'cod1_q4',
            'true_false',
            'Vrai ou faux : Nommer ses variables `prixUnitaireHT` est bien meilleur que `x` ou `a1`.',
            [
              'Vrai — un nom explicite documente le code sans même avoir besoin de commentaire',
              'Faux — les noms courts accélèrent l’exécution',
            ],
            0,
            'Indice : le code est relu 10 fois plus souvent par des humains qu’il n’est écrit.',
            'Exact ! Des noms clairs évitent la moitié des erreurs de logique.'
          ),
        ],
      },
      {
        day: 2,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Conditions (if / else) et clauses de sortie rapide (Early Return)',
        durationMin: 8,
        xpReward: 35,
        objective: 'Écrire des conditions lisibles sans imbriquer 5 niveaux de `if` les uns dans les autres.',
        conceptSummary:
          'Une condition vérifie une règle logique : `===` (égalité stricte), `!==` (différent), `&&` (ET), `||` (OU).\nAu lieu d’écrire des pyramides de `if ... else { if ... else }`, utilise le « Early Return » : traite d’abord les cas invalides et quitte la fonction avec `return`, puis laisse le cas normal respirer tout en bas !',
        example:
          'Avant → Après :\n```js\nfunction validerCommande(user, stock) {\n  if (!user) return "Connecte-toi";\n  if (stock <= 0) return "Rupture de stock";\n  return "Commande confirmée";\n}\n```',
        keyTakeaways: [
          'Toujours utiliser `===` (égalité stricte) plutôt que `==` en JavaScript.',
          'Traiter les erreurs en premier avec `return` (Early Return) garde le code plat.',
          'Tester les deux branches : quand la condition est vraie ET quand elle est fausse.',
        ],
        practicalDrill:
          'Réécris une fonction de validation d’âge/solde en utilisant 2 clauses `if (...) return ...;` au début sans aucun `else` imbriqué.',
        recap: '=== strict + Early Return = logique claire et facile à relire.',
        questions: [
          mkQ(
            'cod2_q1',
            'fill_blank',
            'Complète l’opérateur d’égalité stricte (qui compare à la fois la valeur et le type) :',
            ['===', '=', '==', '=>'],
            0,
            'Indice : un seul = sert à affecter une valeur ; il faut trois signes pour comparer strictement.',
            'Exact ! `===` évite les conversions pièges comme `0 == ""` qui vaut vrai avec `==`.',
            { snippet: 'if (statut ___ "paye") {\n  activerAcces();\n}' }
          ),
          mkQ(
            'cod2_q2',
            'best_step',
            'Pourquoi la technique du « Early Return » (sortir tôt en haut de fonction si invalide) est-elle appréciée ?',
            [
              'Elle évite d’imbriquer 4 niveaux d’accolades et rend la règle métier évidente',
              'Elle empêche la fonction de retourner quoi que ce soit',
              'Elle supprime toutes les variables',
              'Elle ralentit volontairement l’exécution',
            ],
            0,
            'Indice : lis un fichier de haut en bas : moins d’indentation = moins de charge mentale.',
            'Bravo ! Éliminer les cas d’erreur dès les 3 premières lignes rend la suite limpide.'
          ),
          mkQ(
            'cod2_q3',
            'scenario',
            'Que vaut `true && false` (ET logique) par rapport à `true || false` (OU logique) ?',
            [
              '`true && false` vaut false, alors que `true || false` vaut true',
              'Les deux valent true',
              'Les deux valent false',
              'Cela crée une boucle infinie',
            ],
            0,
            'Indice : avec ET (&&), TOUTES les conditions doivent être vraies.',
            'Exact ! `&&` exige 100 % de vrai ; `||` se contente d’au moins un vrai.'
          ),
          mkQ(
            'cod2_q4',
            'true_false',
            'Vrai ou faux : `if (x = 5)` compare x à 5 sans modifier x.',
            [
              'Faux — un seul `=` modifie la variable x ! Il faut écrire `===` pour comparer',
              'Vrai — `=` et `===` sont identiques',
            ],
            0,
            'Indice : c’est l’erreur classique qui provoque des bugs difficiles à repérer.',
            'Exact ! Toujours `===` dans un `if`.'
          ),
        ],
      },
      {
        day: 3,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Listes (Tableaux), boucles (.map / .filter) et automatisation',
        durationMin: 9,
        xpReward: 40,
        objective: 'Traiter 10 ou 10 000 éléments d’une liste automatiquement avec `filter`, `map` et `reduce`.',
        conceptSummary:
          'Dès que tu as plusieurs éléments (clients, produits, tâches), range-les dans un tableau `[item1, item2]`.\nLes 3 opérations modernes indispensables :\n• `.filter(x => condition)` : garder seulement certains éléments.\n• `.map(x => transformation)` : transformer chaque élément sans écraser la liste d’origine.\n• `.reduce((acc, x) => acc + x, 0)` : calculer un total.',
        example:
          'Exemple réel de panier :\n```js\nconst ventes = [12000, 4500, 28000];\nconst grandesVentes = ventes.filter(v => v >= 10000); // [12000, 28000]\n```',
        keyTakeaways: [
          'filter sélectionne ; map transforme ; reduce résume en une valeur.',
          'Ne jamais modifier directement un tableau partagé : renvoie une copie propre.',
          'Toujours vérifier le cas d’un tableau vide `[]`.',
        ],
        practicalDrill:
          'À partir d’une liste d’objets `{ nom, prix, paye }`, filtre ceux où `paye === true` puis additionne les prix.',
        recap: 'filter + map + reduce remplacent 80 % des boucles manuelles fragiles.',
        questions: [
          mkQ(
            'cod3_q1',
            'fill_blank',
            'Complète la méthode de tableau qui ne conserve que les factures dont le montant dépasse 10 000 :',
            ['filter', 'map', 'push', 'sort'],
            0,
            'Indice : on veut filtrer la liste selon une condition.',
            'Exact ! `.filter(...)` renvoie un nouveau tableau contenant uniquement les éléments validant la condition.',
            { snippet: 'const grosses = factures.___(f => f.montant > 10000);' }
          ),
          mkQ(
            'cod3_q2',
            'mcq',
            'Quelle méthode transforme chaque élément d’un tableau (ex : convertir des prix HT en TTC) en gardant le même nombre d’éléments ?',
            ['.map()', '.filter()', '.pop()', '.find()'],
            0,
            'Indice : chaque entrée donne une sortie transformée (1 pour 1).',
            'Exact ! `.map(p => p * 1.18)` applique la conversion sur toute la liste proprement.'
          ),
          mkQ(
            'cod3_q3',
            'error_spotting',
            'Une boucle `for` accède à `items[items.length]` et renvoie `undefined`. Pourquoi ?',
            [
              'Les indices démarrent à 0 : le dernier élément est à `items.length - 1`',
              'Il faut écrire `.size` à la place',
              'Les tableaux commencent à l’indice 1',
              'Le tableau est forcément corrompu',
            ],
            0,
            'Indice : un tableau de 3 éléments a les indices 0, 1 et 2.',
            'Bravo ! C’est la fameuse erreur « off-by-one » : le dernier index valide est toujours `length - 1`.'
          ),
          mkQ(
            'cod3_q4',
            'true_false',
            'Vrai ou faux : `.filter()` et `.map()` laissent le tableau d’origine intact et retournent un nouveau tableau.',
            [
              'Vrai — cette immutabilité évite des effets de bord inattendus',
              'Faux — ils effacent définitivement le tableau d’origine',
            ],
            0,
            'Indice : en programmation moderne (React, Node), éviter de muter les données évite de nombreux bugs.',
            'Exact !'
          ),
        ],
      },
      {
        day: 4,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Fonctions réutilisables, découpage modulaire et API (fetch)',
        durationMin: 9,
        xpReward: 45,
        objective: 'Découper une tâche complexe en petites fonctions propres et gérer proprement les appels réseau `async/await`.',
        conceptSummary:
          'Une fonction qui fait 200 lignes est impossible à tester. Découpe selon la règle « 1 fonction = 1 responsabilité claire ».\nPour communiquer avec un serveur (`fetch`), les réponses mettent quelques millisecondes à arriver :\n1. Déclare la fonction `async`.\n2. Attends la réponse avec `await fetch(...)`.\n3. Vérifie `if (!res.ok)` avant de lire le JSON.\n4. Encadre avec `try / catch` pour afficher un message utile si le réseau coupe.',
        example:
          'Appel serveur fiable :\n```js\nasync function chargerProfil(url) {\n  const res = await fetch(url);\n  if (!res.ok) throw new Error("Serveur indisponible");\n  return await res.json();\n}\n```',
        keyTakeaways: [
          '1 fonction = 1 tâche précise avec paramètres clairs.',
          'Toujours vérifier `res.ok` sur `fetch` (car `fetch` ne rejette pas une erreur 404 ou 500 tout seul).',
          'Gérer le `catch` pour ne jamais planter en silence.',
        ],
        practicalDrill:
          'Écris une fonction `async` qui appelle une URL, vérifie `res.ok`, extrait le JSON et capture toute erreur dans un bloc `try/catch`.',
        recap: 'Fonctions courtes + async/await + check `res.ok` = code réseau fiable.',
        questions: [
          mkQ(
            'cod4_q1',
            'fill_blank',
            'Complète ce code `async` pour attendre réellement la réponse JSON du serveur :',
            ['await', 'return', 'const', 'sync'],
            0,
            'Indice : sans ce mot-clé, tu reçois une Promesse en attente au lieu des données.',
            'Exact ! `await` suspend proprement la fonction jusqu’à réception de la réponse.',
            { snippet: 'const res = ___ fetch("/api/cours");' }
          ),
          mkQ(
            'cod4_q2',
            'order_steps',
            'Remets dans l’ordre les 4 étapes d’un appel API sécurisé côté application :',
            [
              'Envoyer la requête avec await fetch(url)',
              'Vérifier if (!res.ok) pour intercepter les erreurs 400/500',
              'Extraire les données via await res.json()',
              'Capturer les coupures réseau dans catch (err)',
            ],
            0,
            'Indice : on envoie, on contrôle le statut HTTP, on parse le JSON, tout en protégeant l’ensemble.',
            'Bravo ! Cette séquence évite les écrans blancs sur erreur serveur.',
            {
              orderedItems: [
                'Envoyer la requête avec await fetch(url)',
                'Vérifier if (!res.ok) pour intercepter les erreurs 400/500',
                'Extraire les données via await res.json()',
                'Capturer les coupures réseau dans catch (err)',
              ],
            }
          ),
          mkQ(
            'cod4_q3',
            'error_spotting',
            'Pourquoi `fetch("/api/login")` ne déclenche-t-il pas le bloc `catch` quand le serveur répond `401` ou `500` ?',
            [
              'Parce que `fetch` ne rejette que si le réseau est coupé : il faut tester `if (!res.ok)` manuellement',
              'Parce que `catch` est réservé aux boucles',
              'Parce que 401 signifie succès',
              'Parce qu’il faut utiliser `while`',
            ],
            0,
            'Indice : un code HTTP 401 ou 500 reste une réponse reçue du serveur.',
            'Exact ! Toujours tester `if (!res.ok)` avant `res.json()`.'
          ),
          mkQ(
            'cod4_q4',
            'true_false',
            'Vrai ou faux : Si tu oublies `await` devant une promesse, la variable contient `[object Promise]` au lieu des données.',
            [
              'Vrai — une fonction async retourne toujours une Promise tant qu’on ne l’attend pas avec await',
              'Faux — JavaScript devine tout seul qu’il faut attendre',
            ],
            0,
            'Indice : `await` est obligatoire pour obtenir la valeur résolue.',
            'Exact !'
          ),
        ],
      },
      {
        day: 5,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Débogage méthodique : lire les erreurs et corriger en 2 minutes',
        durationMin: 8,
        xpReward: 50,
        objective: 'Lire une trace d’erreur (stack trace), isoler la ligne coupable et vérifier ses hypothèses sans deviner.',
        conceptSummary:
          'Face à un bug, ne change jamais 5 lignes au hasard.\nSuis la méthode scientifique :\n1. Lis le message exact et le numéro de ligne dans la console (ex : `Cannot read properties of undefined (reading "name")` → ton objet est vide !).\n2. Vérifie l’état réel juste avant la ligne qui plante (`console.log` ciblé ou point d’arrêt).\n3. Reproduis sur un petit cas simple et écris un garde-fou (`user?.name ?? ""`) pour qu’il ne revienne jamais.',
        example:
          'Correction d’un crash classique :\n• Crash : `user.profile.city` si `profile` est absent.\n• Fix propre : `user?.profile?.city || "Non précisé"`.',
        keyTakeaways: [
          'Le message d’erreur indique presque toujours la cause exacte et le fichier + numéro de ligne.',
          'Utiliser l’optional chaining `?.` sur les données optionnelles ou externes.',
          'Modifier une seule chose à la fois pour valider la correction.',
        ],
        practicalDrill:
          'Prends un objet incomplet `{ nom: "Koffi" }` sans champ `adresse`, puis lis `personne?.adresse?.ville ?? "Abidjan"` sans faire planter le script.',
        recap: 'Lire l’erreur → inspecter la valeur réelle → sécuriser avec `?.` et `??`.',
        questions: [
          mkQ(
            'cod5_q1',
            'mcq',
            'Que signifie l’erreur très fréquente `Cannot read properties of undefined (reading "email")` ?',
            [
              'Tu tentes de lire `.email` sur une variable qui vaut `undefined` (objet manquant ou pas encore chargé)',
              'L’adresse email ne contient pas de @',
              'Le disque dur est plein',
              'Le mot `email` est interdit en JavaScript',
            ],
            0,
            'Indice : la variable avant le `.email` est vide.',
            'Exact ! Utilise `user?.email` ou vérifie que `user` existe bien avant d’y accéder.'
          ),
          mkQ(
            'cod5_q2',
            'fill_blank',
            'Quel opérateur moderne évite le crash si `user` ou `user.profile` est absent ?',
            ['?.', '!!', '&&', '**'],
            0,
            'Indice : c’est le chaînage optionnel (point d’interrogation suivi d’un point).',
            'Bravo ! `user?.profile?.ville` renvoie proprement `undefined` au lieu de faire planter toute la page.',
            { snippet: 'const ville = user?.profile___ville ?? "Inconnue";' }
          ),
          mkQ(
            'cod5_q3',
            'best_step',
            'Lorsqu’une fonctionnalité échoue dans une application web, par où commencer ?',
            [
              'Ouvrir la console / onglet Réseau pour lire le statut HTTP exact et le message d’erreur',
              'Changer les couleurs CSS',
              'Redémarrer l’écran 10 fois sans lire l’erreur',
              'Supprimer tout le dossier `src`',
            ],
            0,
            'Indice : voir ce que le navigateur et le serveur se disent donne 90 % de la réponse.',
            'Exact ! Toujours regarder Console + Réseau (statut 4xx/5xx et payload) en premier.'
          ),
          mkQ(
            'cod5_q4',
            'true_false',
            'Vrai ou faux : Un bon développeur ne code pas sans bugs — il sait les isoler et les corriger méthodiquement.',
            [
              'Vrai — la maîtrise vient de la méthode de diagnostic et des garde-fous propres',
              'Faux — il ne faut jamais ouvrir le débogueur',
            ],
            0,
            'Indice : même les logiciels géants passent par le débogage quotidien.',
            'Exact !'
          ),
        ],
      },
      {
        day: 6,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Mini-projet : Automatiser un calcul métier complet et fiable',
        durationMin: 10,
        xpReward: 60,
        objective: 'Assembler types, conditions, tableaux, fonctions et sécurité des entrées dans un script complet.',
        conceptSummary:
          'Pour passer au niveau production, ton script doit respecter 4 critères :\n1. Entrées validées (ne jamais faire confiance aveuglément aux données reçues).\n2. Aucun secret ou mot de passe écrit en dur dans le code client.\n3. Cas limites gérés (tableau vide, division par zéro, erreur réseau).\n4. Sortie prévisible et facile à tester.',
        example:
          'Mini-projet : fonction `genererFacture(lignes)` qui filtre les lignes valides (`qte > 0`), calcule le sous-total avec `.reduce()`, applique la remise conditionnelle et renvoie `{ total, nbArticles }`.',
        keyTakeaways: [
          'Valider chaque entrée utilisateur côté serveur aussi.',
          'Garder les clés API privées uniquement dans les variables d’environnement serveur.',
          'Tester systématiquement les cas normaux + un cas vide ou erroné.',
        ],
        practicalDrill:
          'Code la fonction `genererFacture(lignes)` complète et vérifie qu’elle renvoie `{ total: 0, nbArticles: 0 }` quand on lui passe `[]`.',
        recap: 'Validation + Code modulaire + Gestion d’erreurs + Zéro secret exposé = niveau Production.',
        questions: [
          mkQ(
            'cod6_q1',
            'error_spotting',
            'Un développeur écrit sa clé secrète de paiement `sk_live_...` directement dans un fichier React frontend. Quel est le risque ?',
            [
              'N’importe quel visiteur peut lire cette clé dans le navigateur et l’utiliser à son compte',
              'React refuse de compiler le texte',
              'La clé change toute seule chaque heure',
              'Aucun risque si le bouton est caché',
            ],
            0,
            'Indice : tout le code JavaScript envoyé au navigateur est public.',
            'Exact ! Toutes les clés secrètes doivent rester exclusivement côté serveur (`process.env`).'
          ),
          mkQ(
            'cod6_q2',
            'mcq',
            'Pourquoi valider les données côté serveur même si le formulaire frontend a déjà des contrôles ?',
            [
              'Parce qu’on peut appeler directement l’API serveur en contournant l’interface graphique',
              'Pour doubler la taille des formulaires',
              'Parce que le HTML ne supporte pas les champs texte',
              'Pour obliger l’utilisateur à rafraîchir',
            ],
            0,
            'Indice : c’est une règle de sécurité de base (curl/Postman).',
            'Bravo ! La validation côté frontend améliore le confort ; celle côté serveur garantit la sécurité.'
          ),
          mkQ(
            'cod6_q3',
            'best_step',
            'Avant de déployer une modification importante en production, quel réflexe évite les régressions ?',
            [
              'Compiler/linter puis tester le parcours complet (succès + cas d’erreur) sur un environnement local',
              'Déployer les yeux fermés sans compiler',
              'Supprimer tous les logs d’erreur',
              'Renommer tous les fichiers au hasard',
            ],
            0,
            'Indice : compile + lint + test réel.',
            'Exact ! Ce réflexe garantit une mise en ligne sereine et fiable.'
          ),
          mkQ(
            'cod6_q4',
            'true_false',
            'Vrai ou faux : Diviser un programme en petites fonctions testables accélère les évolutions futures.',
            [
              'Vrai — on modifie une brique précise sans casser le reste de l’application',
              'Faux — tout mettre dans un seul bloc de 3 000 lignes est plus rapide',
            ],
            0,
            'Indice : modularité = maintenabilité.',
            'Exact ! Félicitations pour ce parcours technique complet.'
          ),
        ],
      },
    ];
  }

  if (domain === 'speaking') {
    return [
      {
        day: 1,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Les 10 premières secondes : accrocher sans réciter son CV',
        durationMin: 7,
        xpReward: 30,
        objective: 'Ouvrir un pitch ou un entretien avec un message mémorable en 3 phrases nettes.',
        conceptSummary:
          'L’attention de ton interlocuteur se joue dans les 10 premières secondes.\nÉvite les débuts mous (« Euh bonjour, alors je m’appelle X et j’ai fait... »).\n\nApplique l’ouverture en 3 temps :\n1. Qui tu aides / ce que tu apportes concrètement.\n2. Une preuve chiffrée ou réalisation vérifiable.\n3. Pourquoi tu es là aujourd’hui (objectif précis).',
        example:
          'Avant → Après :\n• Avant : « Je suis polyvalent et motivé, je cherche une opportunité. »\n• Après : « J’aide les PME à automatiser leur suivi de ventes sous Excel — j’ai réduit de 4 heures par semaine le reporting dans mon dernier poste. »',
        keyTakeaways: [
          'Commence par la valeur apportée, pas par ta date de naissance ou ta scolarité.',
          'Ancre toujours au moins 1 résultat concret ou chiffré.',
          'Regarde ton auditoire (ou la caméra) et pose ta voix dès le premier mot.',
        ],
        practicalDrill:
          'Rédige et prononce à voix haute ton accroche de 20 secondes devant un miroir ou en t’enregistrant sur téléphone.',
        recap: 'Valeur apportée + Preuve chiffrée + Intention claire = 10 premières secondes gagnées.',
        questions: [
          mkQ(
            'spk1_q1',
            'order_steps',
            'Remets dans le bon ordre la structure d’une accroche percutante en 20 secondes :',
            [
              'Ce que tu résous ou apportes concrètement',
              'Une preuve chiffrée ou réalisation réelle',
              'L’objectif ou la proposition pour la suite',
            ],
            0,
            'Indice : capte l’intérêt, prouve ta crédibilité, puis ouvre la discussion.',
            'Parfait ! Cette structure va droit au but sans perdre l’écoute.',
            {
              orderedItems: [
                'Ce que tu résous ou apportes concrètement',
                'Une preuve chiffrée ou réalisation réelle',
                'L’objectif ou la proposition pour la suite',
              ],
            }
          ),
          mkQ(
            'spk1_q2',
            'error_spotting',
            'Pourquoi dire « Je suis motivé, dynamique et sérieux » dès l’ouverture convainc-t-il peu ?',
            [
              'Tout le monde dit ces adjectifs sans apporter de preuve observable',
              'Ces mots sont trop longs à prononcer',
              'Il faut parler encore plus vite',
              'Il est interdit de sourire',
            ],
            0,
            'Indice : montrer vaut toujours mieux que se décrire avec des adjectifs vagues.',
            'Exact ! Remplace « sérieux » par un exemple précis d’action réussie.'
          ),
          mkQ(
            'spk1_q3',
            'fill_blank',
            'Complète ce réflexe pour transformer une phrase floue en accroche crédible :',
            ['preuve chiffrée', 'liste de diplômes', 'excuse', 'blague longue'],
            0,
            'Indice : un résultat vérifiable marque immédiatement les esprits.',
            'Exact ! Une preuve concrète prouve ton impact mieux que dix adjectifs.',
            { snippet: 'Promesse claire + ___ = Crédibilité immédiate' }
          ),
          mkQ(
            'spk1_q4',
            'true_false',
            'Vrai ou faux : Faire une courte pause de 1 seconde avant de commencer sa première phrase renforce la prestance.',
            [
              'Vrai — le silence initial capte l’attention et calme le débit',
              'Faux — il faut parler avant même de s’asseoir',
            ],
            0,
            'Indice : ceux qui sont à l’aise prennent le temps de poser le regard.',
            'Exact ! Respirer une seconde avant de parler donne tout de suite de l’assurance.'
          ),
        ],
      },
      {
        day: 2,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Structurer ses preuves avec la méthode STAR',
        durationMin: 8,
        xpReward: 35,
        objective: 'Raconter une expérience ou un projet en moins de 90 secondes grâce aux 4 étapes S-T-A-R.',
        conceptSummary:
          'Quand on te demande « Parlez-moi d’une réalisation » ou que tu présentes un cas client, beaucoup s’égarent 5 minutes dans le contexte.\nLa méthode STAR garde ton récit court et punchy :\n• S (Situation) : 1 phrase de contexte.\n• T (Tâche / Problème) : l’enjeu exact à résoudre.\n• A (Action) : ce que TU as fait concrètement (60 % du temps de parole !).\n• R (Résultat) : l’impact mesurable final.',
        example:
          'Exemple STAR (60 s) :\n• S/T : « Notre caisse perdait 2 h par jour à rapprocher les reçus. »\n• A : « J’ai créé un fichier Excel relié aux codes articles avec alertes automatiques. »\n• R : « Clôture ramenée à 15 min et zéro écart sur 3 mois. »',
        keyTakeaways: [
          'Ne passe pas plus de 20 % du temps sur la Situation : va vite vers TON Action.',
          'Utilise « J’ai » quand c’est ton action personnelle plutôt que « On a » vague.',
          'Termine toujours par le Résultat (gain de temps, ventes, clients satisfaits).',
        ],
        practicalDrill:
          'Prépare 1 histoire STAR de 60 secondes sur un problème que tu as résolu et chronomètre-toi.',
        recap: 'S (10 %) → T (10 %) → A (50 %) → R (30 %) = réponse structurée en 60 secondes.',
        questions: [
          mkQ(
            'spk2_q1',
            'order_steps',
            'Ordonne les 4 lettres de la méthode de storytelling professionnel STAR :',
            ['S — Situation (contexte bref)', 'T — Tâche / Défi', 'A — Action personnelle', 'R — Résultat mesurable'],
            0,
            'Indice : suis simplement les lettres S → T → A → R.',
            'Parfait ! Garder cet ordre empêche les digressions interminables.',
            {
              orderedItems: [
                'S — Situation (contexte bref)',
                'T — Tâche / Défi',
                'A — Action personnelle',
                'R — Résultat mesurable',
              ],
            }
          ),
          mkQ(
            'spk2_q2',
            'fill_blank',
            'Dans un récit STAR réussi, quelle partie mérite l’essentiel du temps de parole pour montrer ton savoir-faire ?',
            ['Action', 'Situation', 'Météo du jour', 'Introduction longue'],
            0,
            'Indice : ton interlocuteur veut surtout savoir ce que TOI tu as exécuté.',
            'Exact ! L’Action montre concrètement ta méthode et tes compétences.',
            { snippet: 'Contexte bref → ___ détaillée → Résultat chiffré' }
          ),
          mkQ(
            'spk2_q3',
            'mcq',
            'Pourquoi terminer impérativement par « R (Résultat) » ?',
            [
              'Parce que l’action sans résultat laisse douter de son utilité réelle',
              'Pour éviter de donner des détails',
              'Pour parler plus fort',
              'Pour réciter des définitions',
            ],
            0,
            'Indice : on recrute ou achète pour le résultat produit.',
            'Bravo ! Un chiffre ou un avant/après rend ton récit inoubliable.'
          ),
          mkQ(
            'spk2_q4',
            'true_false',
            'Vrai ou faux : Dire « Nous avons fait ceci » tout le long sans préciser ton rôle rend difficile d’évaluer ta contribution.',
            [
              'Vrai — précise ton action (« J’ai conçu... puis coordonné avec l’équipe »)',
              'Faux — il ne faut jamais dire « Je »',
            ],
            0,
            'Indice : on peut valoriser l’équipe tout en nommant clairement sa part.',
            'Exact !'
          ),
        ],
      },
      {
        day: 3,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Voix, silences, posture et gestion du trac',
        durationMin: 7,
        xpReward: 40,
        objective: 'Transformer les tics de langage (« euh », « du coup ») en silences calmes qui donnent de l’autorité.',
        conceptSummary:
          'Sous stress, on parle trop vite et on remplit chaque demi-seconde de « euh... voilà... ». Pour l’auditoire, cela diminue l’impact d’un excellent propos.\n\n3 réglages physiques immédiats :\n1. Respiration abdominale lente avant de répondre.\n2. Remplacer « euh » par une pause silencieuse bouche fermée (1 seconde paraît longue pour toi, mais donne un air réfléchi aux autres !).\n3. Ancrer les deux pieds au sol et parler sur l’expiration en articulant la fin des phrases.',
        example:
          'Technique : À la fin de chaque idée clé, marque un vrai silence d’une seconde au lieu d’enchaîner « et donc voilà... ».',
        keyTakeaways: [
          'Le silence entre deux idées est ton meilleur outil de charisme.',
          'Ralentir de 15 % rend tout discours plus clair et plus confiant.',
          'Garder la tête droite et les épaules ouvertes améliore la portée de la voix.',
        ],
        practicalDrill:
          'Parle 45 secondes sur ton sujet favori en t’interdisant tout « euh » : remplace chaque hésitation par un silence net.',
        recap: 'Débit posé + fins de phrases tenues + silences assumés = présence naturelle.',
        questions: [
          mkQ(
            'spk3_q1',
            'best_step',
            'Tu cherches un mot en pleine présentation devant un jury. Quel réflexe projette le plus d’assurance ?',
            [
              'Garder le silence 1 seconde en maintenant le regard puis reprendre calmement',
              'Dire « euhhh donc voilà quoi » trois fois vite',
              'Baisser les yeux vers le sol en s’excusant',
              'Accélérer encore plus le débit',
            ],
            0,
            'Indice : un silence posé donne l’impression que tu pèses tes mots.',
            'Exact ! Ce silence de 1 seconde paraît tout à fait naturel et assuré pour l’auditoire.'
          ),
          mkQ(
            'spk3_q2',
            'error_spotting',
            'Un orateur finit toutes ses phrases en baissant le volume et en avalant les deux derniers mots. Quel impact cela a-t-il ?',
            [
              'Ses conclusions perdent en force et paraissent hésitantes',
              'Cela rend le public plus attentif',
              'Cela améliore l’acoustique',
              'Aucun impact',
            ],
            0,
            'Indice : c’est souvent à la fin de la phrase que se trouve l’idée ou le chiffre clé.',
            'Exact ! Soutiens ton souffle jusqu’au point final de chaque phrase.'
          ),
          mkQ(
            'spk3_q3',
            'mcq',
            'Comment réduire le trac physique 30 secondes avant de prendre la parole ?',
            [
              'Faire 3 expirations lentes plus longues que l’inspiration et poser les pieds à plat',
              'Retenir sa respiration le plus longtemps possible',
              'Boire deux cafés d’un coup juste avant',
              'Lire tout son texte à 200 mots/minute',
            ],
            0,
            'Indice : l’expiration longue active le système de calme nerveux.',
            'Bravo ! Expirer lentement (4 s inspire, 6 s expire) fait chuter la pression immédiatement.'
          ),
          mkQ(
            'spk3_q4',
            'true_false',
            'Vrai ou faux : En visioconférence, regarder la lentille de la caméra au moment des phrases clés crée un vrai contact visuel.',
            [
              'Vrai — pour l’interlocuteur, regarder la caméra équivaut à le regarder dans les yeux',
              'Faux — il faut regarder le bas de son propre écran',
            ],
            0,
            'Indice : pense à ce que voit la personne de l’autre côté.',
            'Exact !'
          ),
        ],
      },
      {
        day: 4,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Convaincre et défendre une idée (Structure Problème → Solution → Bénéfice)',
        durationMin: 8,
        xpReward: 45,
        objective: 'Présenter un projet ou une offre pour obtenir un « Oui » grâce à l’architecture Problème → Solution → Preuve → CTA.',
        conceptSummary:
          'On n’adhère pas à une fonctionnalité ; on adhère à la résolution d’un problème qui coûte du temps, de l’argent ou de la sérénité.\n\nEnchaîne toujours :\n1. Problème vécu par ton public (qu’il hoche la tête en disant « oui, c’est vrai »).\n2. Solution simple que tu proposes.\n3. Preuve (cas test, chiffre, démo visuelle).\n4. Appel à décision clair (prochaine étape concrète).',
        example:
          'Pitch projet interne :\n1. « Nos devis prennent 2 jours à envoyer et on perd 1 client sur 4. »\n2. « Ce modèle automatisé génère le PDF en 4 minutes. »\n3. « Testé cette semaine : 3 devis envoyés le jour même, 2 signés. »\n4. « On déploie sur l’équipe lundi ? »',
        keyTakeaways: [
          'Partir du problème du décideur avant de parler de ta solution.',
          'Parler en bénéfices concrets (temps, coûts, fiabilité) plutôt qu’en jargon.',
          'Toujours conclure par une proposition d’étape suivante précise.',
        ],
        practicalDrill:
          'Rédige un mini-pitch de 4 phrases (Problème / Solution / Preuve / Décision) pour défendre une idée auprès d’un client ou d’un manager.',
        recap: 'Problème partagé → Solution simple → Preuve → Prochaine étape = pitch persuasif.',
        questions: [
          mkQ(
            'spk4_q1',
            'order_steps',
            'Ordonne la séquence logique d’un pitch qui fait passer à l’action :',
            [
              'Nommer le problème concret vécu par l’auditoire',
              'Présenter ta solution de façon simple',
              'Apporter une preuve ou démonstration rapide',
              'Proposer une action précise pour décider',
            ],
            0,
            'Indice : sans problème ressenti au départ, la solution paraît inutile.',
            'Bravo ! Cette progression emmène naturellement vers l’accord.',
            {
              orderedItems: [
                'Nommer le problème concret vécu par l’auditoire',
                'Présenter ta solution de façon simple',
                'Apporter une preuve ou démonstration rapide',
                'Proposer une action précise pour décider',
              ],
            }
          ),
          mkQ(
            'spk4_q2',
            'fill_blank',
            'Complète l’équation qui transforme une caractéristique technique en argument convaincant :',
            ['Bénéfice mesurable', 'Mot anglais compliqué', 'Prix barré', 'Tableau de 50 lignes'],
            0,
            'Indice : le client achète ce que la fonctionnalité lui fait gagner.',
            'Exact ! Toujours traduire « Outil X » → « Gain concret pour vous ».',
            { snippet: 'Fonctionnalité technique → ___ pour le client' }
          ),
          mkQ(
            'spk4_q3',
            'scenario',
            'Tu termines un super pitch mais tu dis juste « Voilà, merci beaucoup » sans demander la suite. Que risque-t-il de se passer ?',
            [
              'Les auditeurs applaudissent puis passent à autre chose sans décision prise',
              'Ils signent deux fois plus vite',
              'Ton temps de parole double',
              'Rien de différent',
            ],
            0,
            'Indice : un pitch sans prochaine étape claire reste sans lendemain.',
            'Exact ! Termine toujours par une question ou étape suivante simple (« Testons sur 1 équipe dès mardi ? »).'
          ),
          mkQ(
            'spk4_q4',
            'true_false',
            'Vrai ou faux : Adapter son vocabulaire au niveau de connaissance de son auditoire augmente son adhésion.',
            [
              'Vrai — expliquer simplement prouve qu’on maîtrise vraiment son sujet',
              'Faux — utiliser du jargon obscur impressionne toujours positivement',
            ],
            0,
            'Indice : si ton auditoire ne comprend pas, il ne décide pas.',
            'Exact !'
          ),
        ],
      },
      {
        day: 5,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Répondre aux objections difficiles sans jamais se braquer',
        durationMin: 8,
        xpReward: 50,
        objective: 'Désamorcer une critique, un doute sur le prix ou un manque d’expérience grâce à la méthode Écouter → Valider → Répondre.',
        conceptSummary:
          'Une objection n’est pas une attaque : c’est une question déguisée.\nSi tu réponds sur la défensive, tu crées un conflit. Applique la méthode E-V-R :\n1. Écouter jusqu’au bout sans couper.\n2. Valider (« C’est une vraie question / Je comprends ce point sur les délais... »).\n3. Recadrer avec preuve ou alternative (« Justement, voici comment nous sécurisons cela... »).',
        example:
          'Objection : « Vous n’avez pas encore géré une équipe de 20 personnes. »\n• Réponse E-V-R : « Vous avez raison de vérifier ce point. J’ai piloté 6 personnes sur un projet critique livré à 100 % dans les temps avec la même méthode de suivi, que je peux déjà déployer à 20 personnes. »',
        keyTakeaways: [
          'Ne coupe jamais la parole pendant une objection.',
          'Valide d’abord le souci de l’autre pour faire tomber la tension.',
          'Si tu ne connais pas un chiffre, dis-le honnêtement et engage-toi à le vérifier.',
        ],
        practicalDrill:
          'Choisis la pire question qu’on pourrait te poser en entretien ou en vente et rédige une réponse calme en 3 phrases E-V-R.',
        recap: 'Écouter + Valider + Apporter une preuve factuelle = sérénité sous pression.',
        questions: [
          mkQ(
            'spk5_q1',
            'order_steps',
            'Ordonne la méthode calme pour répondre à une objection ou critique :',
            [
              'Écouter la critique entièrement sans interrompre',
              'Valider la préoccupation avec calme',
              'Répondre par un fait, une preuve ou une solution',
            ],
            0,
            'Indice : calmer l’émotion avant d’argumenter.',
            'Bravo ! Valider désarme la tension et ouvre l’écoute.',
            {
              orderedItems: [
                'Écouter la critique entièrement sans interrompre',
                'Valider la préoccupation avec calme',
                'Répondre par un fait, une preuve ou une solution',
              ],
            }
          ),
          mkQ(
            'spk5_q2',
            'scenario',
            'En face d’un jury, on te pose une question technique très pointue dont tu ignores le détail exact. Quelle est la meilleure réaction ?',
            [
              'Reconnaître franchement ne pas avoir le chiffre précis et expliquer comment tu irais le vérifier',
              'Inventer un chiffre au hasard avec aplomb',
              'Changer brutalement de sujet',
              'Rester muet pendant 20 secondes',
            ],
            0,
            'Indice : l’honnêteté structurée rassure ; le bluff détruit la confiance.',
            'Exact ! Les décideurs apprécient la transparence et la méthode de recherche.'
          ),
          mkQ(
            'spk5_q3',
            'mcq',
            'Pourquoi ne faut-il pas dire « Non mais vous vous trompez » face à un client sceptique ?',
            [
              'Cela braque l’interlocuteur qui va chercher à défendre sa position plutôt que t’écouter',
              'C’est une formule trop polie',
              'Cela raccourcit trop la réunion',
              'Le client préfère être contredit sèchement',
            ],
            0,
            'Indice : personne n’aime perdre la face.',
            'Exact ! Préfère « Je comprends votre vigilance sur ce point ; regardons ensemble les chiffres réels... ».'
          ),
          mkQ(
            'spk5_q4',
            'true_false',
            'Vrai ou faux : Un client qui pose des objections détaillées montre souvent un réel intérêt pour ta proposition.',
            [
              'Vrai — quelqu’un qui s’en fiche ne pose pas de questions précises',
              'Faux — toute question signifie un refus définitif',
            ],
            0,
            'Indice : il cherche à lever ses derniers freins avant d’accepter.',
            'Exact !'
          ),
        ],
      },
      {
        day: 6,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Simulation finale : Pitch complet chronométré de 90 secondes',
        durationMin: 10,
        xpReward: 60,
        objective: 'Enchaîner Accroche, Preuve STAR, Voix posée et Appel à décision dans une prestation fluide.',
        conceptSummary:
          'Pour ancrer durablement tes réflexes d’orateur :\n• Règle des 3 Répétitions : ne lis jamais un texte mot à mot ! Retiens uniquement 3 mots-clés par partie (Accroche / Preuve / Décision) pour rester naturel et spontané.\n• Enregistre-toi en vidéo 90 secondes et évalue : 1) clarté des 10 premières secondes, 2) rythme et silences, 3) conclusion nette.',
        example:
          'Fiche aide-mémoire (3 lignes max) :\n• Ouverture : Problème + Chiffre\n• Cœur : 1 cas STAR prouvé\n• Clôture : Question d’étape suivante',
        keyTakeaways: [
          'Mémoriser un plan en 3 points plutôt qu’un texte appris par cœur.',
          'Se filmer 90 secondes révèle immédiatement les tics à corriger.',
          'Viser la clarté et la générosité envers le public avant la perfection théâtrale.',
        ],
        practicalDrill:
          'Enregistre ton pitch final de 90 secondes en vidéo et coche les 3 critères : accroche nette, preuve chiffrée, fin sur question claire.',
        recap: 'Plan en 3 points + Silence maîtrisé + Preuve STAR + Conclusion claire = Prise de parole d’impact.',
        questions: [
          mkQ(
            'spk6_q1',
            'best_step',
            'Pourquoi vaut-il mieux retenir 3 idées-clés plutôt qu’apprendre un discours de 2 pages mot à mot ?',
            [
              'En cas de trou de mémoire sur un mot, tu continues naturellement sans paniquer et restes vivant',
              'Cela évite d’avoir une intro et une fin',
              'Cela permet de parler deux fois plus vite',
              'Apprendre par cœur garantit toujours plus de spontanéité',
            ],
            0,
            'Indice : le texte appris par cœur crée une voix robotique et le risque du trou noir.',
            'Exact ! Avec un plan en 3 points, tu es présent dans l’échange réel.'
          ),
          mkQ(
            'spk6_q2',
            'fill_blank',
            'Complète l’architecture complète du pitch de 90 secondes :',
            ['Appel à décision', 'Résumé scolaire long', 'Digression', 'Excuse finale'],
            0,
            'Indice : comment fermer un pitch pour obtenir un rendez-vous ou un accord ?',
            'Exact ! Tu boucles toujours avec un appel clair à la prochaine étape.',
            { snippet: 'Accroche 10 s → Preuve STAR → ___ clair' }
          ),
          mkQ(
            'spk6_q3',
            'mcq',
            'Quel outil simple permet de repérer ses propres tics de posture et de voix en 2 minutes ?',
            [
              'Se filmer 60–90 secondes avec son téléphone puis se réécouter une fois',
              'Lire uniquement ses notes dans sa tête',
              'Éviter toute répétition avant le jour J',
              'Parler dans le noir',
            ],
            0,
            'Indice : se voir et s’entendre agit comme un miroir objectif immédiat.',
            'Bravo ! Une seule vidéo d’entraînement corrige 80 % des tics.'
          ),
          mkQ(
            'spk6_q4',
            'true_false',
            'Vrai ou faux : L’aisance à l’oral est un muscle qui se développe dès qu’on s’entraîne à voix haute sur une méthode claire.',
            [
              'Vrai — méthode + répétition à voix haute transforment durablement l’aisance',
              'Faux — on naît bon orateur ou pas',
            ],
            0,
            'Indice : personne ne maîtrise une prise de parole sans l’avoir pratiquée à voix haute.',
            'Exact ! Bravo pour ce parcours complet.'
          ),
        ],
      },
    ];
  }

  if (domain === 'video') {
    return [
      {
        day: 1,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Les 3 premières secondes (Hook) et le rythme de coupe',
        durationMin: 8,
        xpReward: 30,
        objective: 'Capter l’attention dès la seconde 0 et supprimer les temps morts grâce au montage au cut (J-cut / Cut serré).',
        conceptSummary:
          'Sur les réseaux comme en présentation, tu as moins de 3 secondes pour éviter que le spectateur ne passe à la vidéo suivante.\n\nRègles d’or du premier montage :\n1. Supprime toujours la respiration vide et le « Bonjour à tous alors aujourd’hui... » au début.\n2. Démarre directement sur la phrase choc ou le résultat visuel.\n3. Coupe les silences entre tes phrases (« Jump cuts » propres) : garde le rythme vivant sans jamais laisser 2 secondes de vide involontaire.',
        example:
          'Avant → Après :\n• Avant : 3 secondes de caméra qui bouge + « Euh salut la famille... »\n• Après : 0,0 s → Gros plan résultat + « Voici comment gagner 3 h par semaine sur vos devis. »',
        keyTakeaways: [
          'Couper les 2 secondes vides du début de chaque prise.',
          'Annoncer le bénéfice ou la curiosité dès les 3 premières secondes.',
          'Éliminer les « euh » et silences morts sur la piste audio.',
        ],
        practicalDrill:
          'Prends une prise de 40 secondes sur ton téléphone et découpe-la sur CapCut/Premiere jusqu’à obtenir 25 secondes dynamiques sans aucun temps mort.',
        recap: 'Hook immédiat à 0 s + suppression des blancs = rétention multipliée.',
        questions: [
          mkQ(
            'vid1_q1',
            'error_spotting',
            'Une vidéo commence par 4 secondes où l’on voit la personne ajuster son micro puis dire « Bonjour tout le monde ». Que va faire la majorité du public ?',
            [
              'Quitter ou scroller avant même d’entendre le vrai sujet',
              'Attendre patiemment 20 secondes',
              'Partager immédiatement la vidéo',
              'Monter le son au maximum',
            ],
            0,
            'Indice : l’attention initiale se joue en 2 à 3 secondes.',
            'Exact ! Toujours couper la mise en place et démarrer droit sur l’accroche.'
          ),
          mkQ(
            'vid1_q2',
            'fill_blank',
            'Quelle fenêtre critique détermine si un spectateur reste regarder la suite de ta vidéo courte ?',
            ['3 premières secondes', '30 dernières secondes', '5e minute', 'Générique de fin'],
            0,
            'Indice : c’est le rôle du « Hook » d’ouverture.',
            'Exact ! Les 3 premières secondes doivent créer curiosité ou promesse claire.',
            { snippet: 'Rétention vidéo : tout se joue dans les ___.' }
          ),
          mkQ(
            'vid1_q3',
            'order_steps',
            'Ordonne la structure narrative la plus efficace pour une vidéo courte ou tutoriel :',
            [
              'Accroche choc (0–3 s : problème ou résultat)',
              'Corps rapide (étapes concrètes ou preuve visuelle)',
              'Clôture nette (résumé + invitation à agir)',
            ],
            0,
            'Indice : capter, démontrer, orienter.',
            'Bravo ! Cette charpente en 3 actes garde l’attention du début à la fin.',
            {
              orderedItems: [
                'Accroche choc (0–3 s : problème ou résultat)',
                'Corps rapide (étapes concrètes ou preuve visuelle)',
                'Clôture nette (résumé + invitation à agir)',
              ],
            }
          ),
          mkQ(
            'vid1_q4',
            'true_false',
            'Vrai ou faux : Zoomer légèrement (ex : 100 % → 112 %) à chaque coupe entre deux phrases masque le saut visuel et dynamise le récit.',
            [
              'Vrai — cette micro-variation d’échelle évite la sensation de coupure sèche',
              'Faux — il ne faut jamais changer de cadrage dans un tutoriel',
            ],
            0,
            'Indice : c’est la technique standard des vidéos YouTube et Reels modernes.',
            'Exact !'
          ),
        ],
      },
      {
        day: 2,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Son clair, musique dosée et sous-titres lisibles',
        durationMin: 8,
        xpReward: 35,
        objective: 'Rendre la voix parfaitement audible en toutes conditions et placer les sous-titres en zone sûre.',
        conceptSummary:
          'Le public pardonne une image moyenne, mais quitte immédiatement si le son est mauvais ou saturé.\n\n3 réglages audio et texte pro :\n1. Voix principale : autour de -6 dB à -3 dB (jamais dans le rouge 0 dB).\n2. Musique de fond : très basse derrière la voix (-24 dB à -18 dB), sinon elle couvre les mots.\n3. Sous-titres : 80 % regardent sans le son au bureau ou dans les transports ! Place-les dans la zone centrale/basse sûre sans qu’ils soient cachés par les boutons TikTok/Reels.',
        example:
          'Mixage équilibré :\n• Voix : -6 dB (claire)\n• Musique : -22 dB (soutien discret)\n• Sous-titres : police sans-serif grasse + fin contour sombre.',
        keyTakeaways: [
          'La voix doit toujours dominer nettement la musique (-22 dB environ).',
          'Ne jamais toucher le plafond 0 dB (saturation irréparable).',
          'Éviter les bords bas et droits sur format vertical 9:16 (zones couvertes par les icônes).',
        ],
        practicalDrill:
          'Importe une piste voix et une musique dans ton éditeur, règle la musique à -22 dB puis ajoute des sous-titres centrés lisibles.',
        recap: 'Voix -6 dB + Musique -22 dB + Sous-titres en zone sûre = confort pro immédiat.',
        questions: [
          mkQ(
            'vid2_q1',
            'fill_blank',
            'Pour éviter d’étouffer la voix parlée, à quel niveau placer généralement une musique de fond ?',
            ['-22 dB', '0 dB', '+6 dB', '-2 dB'],
            0,
            'Indice : beaucoup plus bas que la voix (qui tourne autour de -6 dB).',
            'Exact ! Entre -24 dB et -18 dB, la musique accompagne l’émotion sans jamais gêner l’écoute.',
            { snippet: 'Voix claire (-6 dB) vs Musique de fond (___)' }
          ),
          mkQ(
            'vid2_q2',
            'error_spotting',
            'Sur un Reel 9:16, tes sous-titres sont collés tout en bas de l’écran. Que se passe-t-il après publication ?',
            [
              'Ils sont recouverts par la description et les boutons J’aime/Commenter de l’application',
              'La vidéo devient en noir et blanc',
              'Le son se coupe automatiquement',
              'La résolution passe en 4K',
            ],
            0,
            'Indice : pense aux « safe zones » (zones sûres) des plateformes sociales.',
            'Exact ! Laisse toujours environ 20 % de marge libre en bas et à droite.'
          ),
          mkQ(
            'vid2_q3',
            'mcq',
            'Pourquoi la qualité du son compte-t-elle souvent plus que la caméra 4K ?',
            [
              'Un son criard ou noyé dans l’écho fatigue l’oreille en 5 secondes et fait fuir le spectateur',
              'La caméra 4K n’enregistre pas les couleurs',
              'Les téléphones ne lisent que le MP3',
              'La vidéo pèse zéro mégaoctet',
            ],
            0,
            'Indice : filme près d’une fenêtre avec rideaux ou un petit micro-cravate.',
            'Bravo ! Un téléphone à 1080p + un bon son clair bat une caméra cinéma avec un son lointain.'
          ),
          mkQ(
            'vid2_q4',
            'true_false',
            'Vrai ou faux : Ajouter des sous-titres dynamiques augmente fortement le visionnage jusqu’au bout.',
            [
              'Vrai — beaucoup de gens regardent en silence dans les transports ou au travail',
              'Faux — les sous-titres servent uniquement au cinéma',
            ],
            0,
            'Indice : l’œil lit souvent plus vite et reste accroché à l’écran.',
            'Exact !'
          ),
        ],
      },
      {
        day: 3,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Plans d’illustration (B-roll), cadrage et lumière naturelle',
        durationMin: 8,
        xpReward: 40,
        objective: 'Illustrer ce que tu dis grâce aux plans B-roll et maîtriser la règle face à la lumière.',
        conceptSummary:
          'Rester 60 secondes sur le même visage qui parle finit par ennuyer. Dès que tu cites un objet, un logiciel ou une scène, recouvre 3 secondes par un « B-roll » (plan d’illustration : mains qui tapent, écran, produit en action) pendant que ta voix continue dessous !\n\nCôté prise de vue :\n• Place-toi FACE à une fenêtre (lumière douce sur le visage), jamais dos à la fenêtre (contre-jour sombre).\n• Aligne les yeux sur le tiers supérieur du cadre (règle des tiers).',
        example:
          'Séquence pro de 15 s :\n• 0–4 s : Toi face caméra (Accroche)\n• 4–9 s : B-roll écran qui montre le chiffre réel (ta voix continue)\n• 9–15 s : Retour visage pour conclure.',
        keyTakeaways: [
          'B-roll = montrer visuellement ce que la voix explique.',
          'Toujours face à la source de lumière, jamais dos à la fenêtre.',
          'Yeux alignés sur la ligne du tiers supérieur, pas tout en bas du cadre.',
        ],
        practicalDrill:
          'Filme 10 secondes face à une fenêtre, puis ajoute par-dessus 3 secondes de plan filmé sur ton travail ou ordinateur.',
        recap: 'Lumière de face + tiers supérieur + B-roll toutes les 5–8 s = rendu cinéma accessible.',
        questions: [
          mkQ(
            'vid3_q1',
            'mcq',
            'Qu’est-ce qu’un « B-roll » au montage vidéo ?',
            [
              'Un plan d’illustration posé au-dessus de la voix pour montrer concrètement ce qu’on explique',
              'Une erreur d’exportation en basse qualité',
              'Le bouton pour couper la vidéo en deux',
              'Une musique de fin',
            ],
            0,
            'Indice : la piste audio continue, seule l’image illustre.',
            'Exact ! Le B-roll prouve visuellement le propos et relance l’attention.'
          ),
          mkQ(
            'vid3_q2',
            'error_spotting',
            'Tu filmes devant une baie vitrée lumineuse derrière ton dos : ton visage ressort tout noir. Comment corriger immédiatement ?',
            [
              'Te tourner pour avoir la fenêtre face à toi (ou à 45°), pas dans ton dos',
              'Fermer tous les volets et filmer dans le noir total',
              'Mettre un filtre rouge vif',
              'Reculer de 10 mètres',
            ],
            0,
            'Indice : la caméra règle la luminosité sur le fond très clair si tu es en contre-jour.',
            'Exact ! Face à la fenêtre, la lumière naturelle devient ton meilleur projecteur gratuit.'
          ),
          mkQ(
            'vid3_q3',
            'fill_blank',
            'Sur la grille de cadrage (règle des tiers), sur quelle ligne placer les yeux du sujet ?',
            ['tiers supérieur', 'tout en bas', 'coin inférieur gauche', 'bord extrême droit'],
            0,
            'Indice : ni trop d’espace vide au-dessus de la tête, ni le front coupé.',
            'Parfait ! Aligner les yeux sur le tiers supérieur donne un cadre naturellement équilibré.',
            { snippet: 'Cadrage portrait : yeux alignés sur la ligne du ___' }
          ),
          mkQ(
            'vid3_q4',
            'true_false',
            'Vrai ou faux : Nettoyer la lentille du téléphone avec un chiffon doux avant de filmer évite l’effet voilé et flou sur les lumières.',
            [
              'Vrai — les traces de doigts créent un halo terne sur chaque plan',
              'Faux — le capteur corrige la graisse sur la vitre',
            ],
            0,
            'Indice : réflexe de 2 secondes avant chaque tournage.',
            'Exact !'
          ),
        ],
      },
      {
        day: 4,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Transitions naturelles, J-cut et rythme sonore',
        durationMin: 8,
        xpReward: 45,
        objective: 'Fluidifier tes coupes grâce au J-cut (le son arrive 0,5 s avant l’image) sans abuser des effets gadgets.',
        conceptSummary:
          'Les débutants mettent 15 transitions tourbillon ou flash entre chaque scène : cela distrait et fait amateur.\nLes monteurs pro utilisent surtout le cut franc… et le secret du **J-cut** : faire démarrer le son du plan suivant 0,3 à 0,5 seconde AVANT que l’image ne change ! Le cerveau anticipe la suite et la transition paraît invisible et fluide.',
        example:
          'Dans ta timeline :\n• Piste Image : Plan A → Plan B à 00:10\n• Piste Audio du Plan B : commence dès 00:09.5 sous la fin visuelle du Plan A.',
        keyTakeaways: [
          '90 % des coupes efficaces sont des cuts francs bien rythmés, pas des transitions 3D.',
          'Le J-cut (son avant image) adoucit les changements de scène.',
          'Cale tes plans rapides sur les temps forts du rythme musical.',
        ],
        practicalDrill:
          'Décale légèrement l’audio d’un deuxième plan de 0,4 s vers la gauche sous le premier plan et écoute la fluidité obtenue.',
        recap: 'Cut franc + J-cut audio + zéro surcharge d’effets = montage fluide et mature.',
        questions: [
          mkQ(
            'vid4_q1',
            'mcq',
            'En quoi consiste un « J-cut » dans un logiciel de montage ?',
            [
              'L’audio de la séquence suivante démarre une fraction de seconde avant l’apparition de son image',
              'La vidéo tourne à 90 degrés en forme de J',
              'On coupe toute la bande son',
              'On ajoute du jaune sur la vidéo',
            ],
            0,
            'Indice : la piste audio dépasse à gauche sous l’image précédente, dessinant un « J ».',
            'Exact ! C’est la technique numéro 1 des documentaires et montages fluides.'
          ),
          mkQ(
            'vid4_q2',
            'error_spotting',
            'Un montage utilise des explosions, rotations et zooms 3D à chaque coupe toutes les 3 secondes. Quel est le problème ?',
            [
              'Les effets gratuits fatiguent l’œil et détournent l’attention du message principal',
              'Les vidéos MP4 refusent les transitions',
              'Le montage devient trop court',
              'Cela augmente trop la qualité de la voix',
            ],
            0,
            'Indice : l’effet doit servir le récit, jamais voler la vedette.',
            'Exact ! Garde les transitions marquées pour les vrais changements de chapitre.'
          ),
          mkQ(
            'vid4_q3',
            'fill_blank',
            'Complète l’astuce simple pour donner immédiatement du rythme à une suite de B-rolls :',
            ['temps forts musicaux', 'fichiers PDF', 'numéros de série', 'bords noirs'],
            0,
            'Indice : l’oreille attend que l’image change sur le beat.',
            'Exact ! Aligner les coupes visuelles sur les temps forts du rythme crée une énergie immédiate.',
            { snippet: 'Synchroniser les coupes sur les ___.' }
          ),
          mkQ(
            'vid4_q4',
            'true_false',
            'Vrai ou faux : Raccourcir une vidéo de 2 minutes à 55 secondes ultra denses augmente presque toujours sa performance.',
            [
              'Vrai — la densité d’intérêt par seconde prime sur la durée brute',
              'Faux — plus une vidéo est longue, plus tout le monde la regarde en entier',
            ],
            0,
            'Indice : coupe impitoyablement tout plan qui n’apporte pas une nouvelle info.',
            'Exact !'
          ),
        ],
      },
      {
        day: 5,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Couleur rapide, habillage titre et formats 9:16 vs 16:9',
        durationMin: 8,
        xpReward: 50,
        objective: 'Équilibrer luminosité/contraste de 2 plans différents et exporter au bon format selon la plateforme.',
        conceptSummary:
          'Si ton plan A est froid et sombre et ton plan B jaune et surexposé, le montage paraît décousu.\nFais une correction couleur légère en 3 curseurs : Exposition → Contraste → Balance des blancs (pour garder des blancs neutres et des teints naturels).\n\nChoisis le bon format avant de commencer :\n• 9:16 (1080×1920) : Reels, Shorts, TikTok.\n• 16:9 (1920×1080) : YouTube, présentations, écrans PC.',
        example:
          'Preset export universel propre :\n• Résolution : 1080p · 30 fps (ou 60 fps pour action rapide)\n• Format : MP4 (H.264) · Débit élevé net.',
        keyTakeaways: [
          'Toujours fixer le format (9:16 ou 16:9) dès la création du projet.',
          'Ajuster l’exposition et la balance des blancs pour uniformiser les plans.',
          'Exporter en 1080p MP4 H.264 pour une compatibilité parfaite partout.',
        ],
        practicalDrill:
          'Règle la balance des blancs et le contraste sur 2 clips tournés à des moments différents pour qu’ils semblent filmés ensemble.',
        recap: 'Format adapté + lumière harmonisée + export 1080p MP4 = rendu homogène.',
        questions: [
          mkQ(
            'vid5_q1',
            'fill_blank',
            'Quel ratio d’aspect vertical correspond aux formats TikTok, Instagram Reels et YouTube Shorts ?',
            ['9:16', '16:9', '4:3', '21:9'],
            0,
            'Indice : largeur 1080 px, hauteur 1920 px.',
            'Exact ! 9:16 occupe tout l’écran d’un smartphone tenu verticalement.',
            { snippet: 'YouTube horizontal = 16:9 | Reels & Shorts verticaux = ___' }
          ),
          mkQ(
            'vid5_q2',
            'mcq',
            'À quoi sert le réglage « Balance des blancs » (Température) sur un clip vidéo ?',
            [
              'À corriger une teinte trop jaune ou trop bleue pour retrouver des couleurs naturelles fidèles',
              'À ajouter des sous-titres blancs',
              'À couper le bruit du vent',
              'À accélérer la vidéo x2',
            ],
            0,
            'Indice : sous une ampoule chaude ou un néon froid, la peau prend une dominante.',
            'Bravo ! Harmoniser la température entre clips donne une cohérence visuelle immédiate.'
          ),
          mkQ(
            'vid5_q3',
            'best_step',
            'Tu as fini ton montage de 45 s en 1080p. Quel format d’export offre le meilleur compromis qualité/poids pour le web et WhatsApp/réseaux ?',
            [
              'MP4 (codec H.264) en 1080p',
              'AVI non compressé de 4 Go',
              'Suite d’images PNG',
              'GIF de 320 px',
            ],
            0,
            'Indice : le standard universel accepté par tous les navigateurs et téléphones.',
            'Exact ! MP4 H.264 garantit fluidité, netteté et lecture instantanée.'
          ),
          mkQ(
            'vid5_q4',
            'true_false',
            'Vrai ou faux : Augmenter la saturation et le contraste à +80 % donne un rendu artificiel et abîme les visages.',
            [
              'Vrai — la retouche couleur doit rester subtile (+5 à +15 %)',
              'Faux — il faut toujours pousser tous les curseurs à fond',
            ],
            0,
            'Indice : les peaux deviennent orange si on pousse la saturation.',
            'Exact !'
          ),
        ],
      },
      {
        day: 6,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Projet final : Produire une vidéo complète de 45 s prête à publier',
        durationMin: 10,
        xpReward: 60,
        objective: 'Assembler Hook, B-rolls, mixage audio, sous-titres en zone sûre et miniature/couverture accrocheuse.',
        conceptSummary:
          'La meilleure vidéo échoue si personne ne clique dessus ou ne reste plus de 3 secondes.\nTermine chaque production par ce contrôle qualité complet :\n1. Couverture / Miniature lisible (titre en 3–5 mots forts, visage ou résultat clair).\n2. Visionnage complet SANS couper pour vérifier les faux raccords ou bruits parasites.\n3. Lecture sur téléphone avant publication (vérifier les marges des sous-titres et le volume).',
        example:
          'Pipeline final : Montage cut serré → B-roll → Audio -6/-22 dB → Sous-titres zone sûre → Couverture claire → Export MP4 1080p.',
        keyTakeaways: [
          'Toujours vérifier le rendu final sur un vrai téléphone avant diffusion.',
          'Soigner la couverture (3–5 mots max, gros contraste).',
          'Enchaîner régulièrement des vidéos courtes fait progresser 10 fois plus vite.',
        ],
        practicalDrill:
          'Exporte ta vidéo complète de 45 s, transfère-la sur ton téléphone et passe la checklist des 5 points avant de valider.',
        recap: 'Hook 3 s + Rythme serré + Mixage -6/-22 dB + Sous-titres + Contrôle mobile = niveau Créateur Pro.',
        questions: [
          mkQ(
            'vid6_q1',
            'order_steps',
            'Remets dans l’ordre efficace les phases de post-production d’une vidéo :',
            [
              'Dérusher et couper les temps morts (Montage cut)',
              'Ajouter les B-rolls et ajuster les J-cuts',
              'Mixer voix (-6 dB) et musique (-22 dB)',
              'Poser les sous-titres en zone sûre et exporter en MP4',
            ],
            0,
            'Indice : toujours poser les sous-titres APRÈS avoir finalisé toutes les coupes de timing.',
            'Parfait ! Si tu sous-titres avant de couper, tu dois tout décaler ensuite.',
            {
              orderedItems: [
                'Dérusher et couper les temps morts (Montage cut)',
                'Ajouter les B-rolls et ajuster les J-cuts',
                'Mixer voix (-6 dB) et musique (-22 dB)',
                'Poser les sous-titres en zone sûre et exporter en MP4',
              ],
            }
          ),
          mkQ(
            'vid6_q2',
            'best_step',
            'Avant de publier une vidéo destinée à Instagram, TikTok ou LinkedIn, quel contrôle final évite les déceptions ?',
            [
              'Lire le fichier MP4 exporté directement sur son smartphone (son + marges des textes)',
              'Publier sans jamais regarder l’export',
              'Supprimer les fichiers sources avant d’avoir vérifié l’export',
              'Baisser la résolution en 360p',
            ],
            0,
            'Indice : l’écran de montage PC cache parfois des textes trop petits sur mobile.',
            'Exact ! Un visionnage mobile de 45 s sécurise toute ta diffusion.'
          ),
          mkQ(
            'vid6_q3',
            'mcq',
            'Combien de mots maximum recommander sur la miniature / couverture d’une vidéo pour être lue en 1 seconde ?',
            ['3 à 5 mots forts', '25 mots en petit paragraphe', '0 mot et écran noir', 'Un article complet'],
            0,
            'Indice : sur un fil d’actualité, la miniature est minuscule.',
            'Bravo ! 3 à 5 mots contrastés donnent immédiatement envie de cliquer.'
          ),
          mkQ(
            'vid6_q4',
            'true_false',
            'Vrai ou faux : Terminer sur une invitation claire (commentaire, essai ou lien) donne un vrai but à ta vidéo.',
            [
              'Vrai — un appel à l’action simple transforme les vues en engagement réel',
              'Faux — il faut couper la vidéo au milieu d’une phrase',
            ],
            0,
            'Indice : dis clairement au spectateur quelle est la suite.',
            'Exact ! Bravo pour ce parcours Média & Montage vidéo.'
          ),
        ],
      },
    ];
  }

  // domain === 'marketing'
  return [
    {
      day: 1,
      unitOrder: 1,
      unitTitle: unit1Title,
      unitDescription: unit1Desc,
      title: 'Ciblage précis : qui a vraiment besoin de ton offre aujourd’hui ?',
      durationMin: 8,
      xpReward: 30,
      objective: 'Définir ton client idéal par son problème urgent plutôt que par des généralités vagues.',
      conceptSummary:
        '« Tout le monde peut acheter mon produit » est le meilleur moyen de ne convaincre personne.\nPlus ton message est général, moins quelqu’un se sent concerné.\n\nPour cibler efficacement, définis 3 éléments :\n1. Qui : métier, situation concrète ou étape de vie.\n2. Douleur urgente : ce qui lui fait perdre temps, argent ou clients cette semaine.\n3. Désir précis : le résultat mesurable qu’il veut obtenir.',
      example:
        'Avant → Après :\n• Avant : « Formations en ligne pour tous ! »\n• Après : « Maîtrise Excel et décroche ton poste administratif en 2 semaines, même en partant de zéro. »',
      keyTakeaways: [
        'Parler à quelqu’un en particulier déclenche l’action bien mieux que parler à « tout le monde ».',
        'Identifier la douleur urgente du client avant les caractéristiques du produit.',
        'Reprendre les mots exacts utilisés par les clients.',
      ],
      practicalDrill:
        'Écris en 1 phrase claire le profil exact de ton client idéal + son problème n°1 + le résultat promis.',
      recap: 'Cible précise + Problème urgent + Résultat concret = message impossible à ignorer.',
      questions: [
        mkQ(
          'mkt1_q1',
          'error_spotting',
          'Une publicité dit : « Nos services s’adressent à tout le monde, particuliers comme grandes multinationales, pour tous vos besoins ». Pourquoi convertit-elle mal ?',
          [
            'Le message est trop flou : personne ne s’y reconnaît personnellement',
            'La phrase est trop courte',
            'Il manque un numéro de fax',
            'Le prix devrait être caché à vie',
          ],
          0,
          'Indice : quand on vise tout le monde, personne ne se dit « c’est exactement pour moi ».',
          'Exact ! Spécialiser son message augmente tout de suite le taux de clic et de confiance.'
        ),
        mkQ(
          'mkt1_q2',
          'fill_blank',
          'Complète la formule d’accroche client la plus efficace :',
          ['problème urgent', 'logo en grand', 'historique depuis 1998', 'liste de 20 options'],
          0,
          'Indice : les gens agissent vite pour résoudre ce qui les bloque aujourd’hui.',
          'Parfait ! Nommer le problème urgent puis offrir un résultat clair déclenche l’intérêt.',
          { snippet: 'J’aide [Cible précise] à résoudre [___] pour obtenir [Résultat].' }
        ),
        mkQ(
          'mkt1_q3',
          'mcq',
          'Où trouver les meilleurs mots pour rédiger tes textes de vente ?',
          [
            'Directement dans les questions, messages et avis réels de tes clients',
            'Dans un dictionnaire de mots savants',
            'En inventant du jargon technique complexe',
            'En copiant le concurrent mot pour mot',
          ],
          0,
          'Indice : le client achète quand il entend exactement ses propres mots.',
          'Bravo ! Écouter les clients fournit gratuitement les meilleurs arguments.'
        ),
        mkQ(
          'mkt1_q4',
          'true_false',
          'Vrai ou faux : Un petit marché bien ciblé est souvent plus rentable au départ qu’un marché immense mais indifférent.',
          [
            'Vrai — dominer un créneau précis génère vite bouche-à-oreille et trésorerie',
            'Faux — il faut attaquer tous les pays dès le premier jour',
          ],
          0,
          'Indice : la concentration crée l’effet levier.',
          'Exact !'
        ),
      ],
    },
    {
      day: 2,
      unitOrder: 1,
      unitTitle: unit1Title,
      unitDescription: unit1Desc,
      title: 'Offre irrésistible : transformer des caractéristiques en valeur',
      durationMin: 8,
      xpReward: 35,
      objective: 'Présenter ton prix et ton offre de manière que le client voie immédiatement que le gain dépasse le coût.',
      conceptSummary:
        'Le client n’achète jamais uniquement des heures ou des fichiers : il achète la transformation finale.\n\nComment rendre une offre évidente :\n1. Nomme le résultat final concret (pas seulement « 5 séances »).\n2. Ajoute des preuves (captures, avis, démonstration avant/après).\n3. Réduis le risque perçu (essai transparent, garantie claire, étapes simples).\n4. Rends le tarif limpide sans frais cachés.',
      example:
        'Transformation d’offre :\n• Caractéristique : « Pack 3 modèles Word. »\n• Offre forte : « Pack Carrière prêt en 15 min + Lettre adaptée + Guide d’entretien — tout prêt pour postuler ce soir. »',
      keyTakeaways: [
        'Toujours relier chaque élément du pack au résultat qu’il débloque.',
        'Supprimer les frictions (paiement simple, accès immédiat, zéro surprise).',
        'Réduire la peur de se tromper grâce à une preuve ou un essai clair.',
      ],
      practicalDrill:
        'Prends un service ou produit que tu vends (ou veux lancer) et réécris ses 3 puces en bénéfices concrets pour l’acheteur.',
      recap: 'Transformation claire + Preuve + Risque réduit = offre à forte valeur perçue.',
      questions: [
        mkQ(
          'mkt2_q1',
          'scenario',
          'Un client hésite à acheter un abonnement à cause de la peur d’être déçu. Quel levier débloque le plus la vente honnêtement ?',
          [
            'Une démonstration réelle ou un essai transparent + preuves de résultats clients',
            'Masquer le bouton de résiliation',
            'Multiplier le prix par 3',
            'Ajouter un compte à rebours faux',
          ],
          0,
          'Indice : baisser le risque perçu facilite la décision.',
          'Exact ! La transparence et l’essai réel bâtissent la confiance et la fidélité.'
        ),
        mkQ(
          'mkt2_q2',
          'fill_blank',
          'Complète le principe psychologique d’une décision d’achat :',
          ['Valeur perçue', 'Complexité technique', 'Nombre de pages', 'Durée d’attente'],
          0,
          'Indice : on achète dès que le gain ressenti dépasse largement l’effort financier.',
          'Exact ! Augmenter la clarté de la valeur perçue évite d’avoir à brader ses prix.',
          { snippet: 'Achat déclenché quand ___ > Prix demandé' }
        ),
        mkQ(
          'mkt2_q3',
          'mcq',
          'Quelle formulation valorise le mieux un service de création de CV ?',
          [
            '« Décrochez plus d’entretiens grâce à un CV optimisé ATS et lisible en 6 secondes »',
            '« Document A4 format .docx avec marges 2 cm »',
            '« Texte saisi au clavier sous logiciel »',
            '« Prestation bureautique diverse »',
          ],
          0,
          'Indice : mets l’accent sur ce que le client obtient (des entretiens).',
          'Bravo ! Le client achète la finalité, pas le format du fichier.'
        ),
        mkQ(
          'mkt2_q4',
          'true_false',
          'Vrai ou faux : Donner 2 options d’abonnement claires (ex : Personnel vs Business) facilite le choix comparé à 7 formules confuses.',
          [
            'Vrai — trop de choix paralyse la décision (« paradoxe du choix »)',
            'Faux — proposer 12 tarifs augmente toujours les ventes',
          ],
          0,
          'Indice : 2 ou 3 paliers nets permettent de décider en 10 secondes.',
          'Exact !'
        ),
      ],
    },
    {
      day: 3,
      unitOrder: 1,
      unitTitle: unit1Title,
      unitDescription: unit1Desc,
      title: 'Copywriting simple : la formule AIDA qui fait cliquer',
      durationMin: 8,
      xpReward: 40,
      objective: 'Rédiger des posts, pages et messages WhatsApp structurés avec A-I-D-A sans phrases creuses.',
      conceptSummary:
        'Pas besoin d’être écrivain pour bien vendre à l’écrit. Utilise la charpente universelle AIDA :\n• A (Attention) : 1ère ligne qui stoppe le scroll (chiffre, question vraie ou erreur fréquente).\n• I (Intérêt) : explique pourquoi cela arrive et ce qui change tout.\n• D (Désir) : montre le résultat concret / témoignage / avant-après.\n• A (Action) : 1 seul lien ou instruction claire pour passer à l’étape suivante.',
      example:
        'Message AIDA court :\n• A : « 80 % des candidatures sont filtrées avant même d’être lues par un humain. »\n• I : « Un seul format mal aligné bloque les logiciels RH. »\n• D : « En 3 minutes, passez votre dossier en version conforme et claire. »\n• A : « Testez votre score gratuitement ci-dessous. »',
      keyTakeaways: [
        'La 1ère phrase a un seul job : faire lire la 2e phrase.',
        'Aérer les paragraphes (1 à 2 lignes max) pour une lecture fluide sur mobile.',
        'Un seul appel à l’action clair par message.',
      ],
      practicalDrill:
        'Rédige un post LinkedIn ou WhatsApp de 6 lignes suivant exactement les 4 étapes Attention → Intérêt → Désir → Action.',
      recap: 'Attention + Intérêt + Désir + 1 Action claire = texte court qui convertit.',
      questions: [
        mkQ(
          'mkt3_q1',
          'order_steps',
          'Remets dans l’ordre les 4 étapes de la méthode de rédaction commerciale AIDA :',
          ['A — Attention (accroche forte)', 'I — Intérêt (explication du problème)', 'D — Désir (résultat & preuve)', 'A — Action (lien ou consigne claire)'],
          0,
          'Indice : suis les initiales A → I → D → A.',
          'Exact ! Cette progression suit le chemin naturel d’une décision humaine.',
          {
            orderedItems: [
              'A — Attention (accroche forte)',
              'I — Intérêt (explication du problème)',
              'D — Désir (résultat & preuve)',
              'A — Action (lien ou consigne claire)',
            ],
          }
        ),
        mkQ(
          'mkt3_q2',
          'fill_blank',
          'Sur téléphone, quelle longueur maximale de paragraphe garde le lecteur accroché jusqu’au lien final ?',
          ['2 à 3 lignes', '25 lignes compactes', '1 bloc sans point', '500 mots collés'],
          0,
          'Indice : un « mur de texte » fait refermer le message avant de le lire.',
          'Parfait ! Sauter une ligne toutes les 2–3 phrases rend la lecture instantanée.',
          { snippet: 'Texte mobile efficace : paragraphes courts de ___ max.' }
        ),
        mkQ(
          'mkt3_q3',
          'error_spotting',
          'Un email promotionnel contient 5 liens différents vers 5 produits différents. Quel risque principal cela crée-t-il ?',
          [
            'Le lecteur hésite entre 5 chemins et finit par ne cliquer sur aucun',
            'L’email se supprime tout seul',
            'Cela multiplie les achats par 5',
            'Le texte devient plus court',
          ],
          0,
          'Indice : un message = un objectif.',
          'Exact ! Garde un seul appel à l’action principal pour maximiser les clics.'
        ),
        mkQ(
          'mkt3_q4',
          'true_false',
          'Vrai ou faux : Écrire simplement comme on parle à un ami pro est souvent plus vendeur que le style administratif pompeux.',
          [
            'Vrai — la simplicité crée proximité et compréhension immédiate',
            'Faux — il faut employer « par la présente nous vous prions d’agréer » sur les réseaux',
          ],
          0,
          'Indice : clarté = confiance.',
          'Exact !'
        ),
      ],
    },
    {
      day: 4,
      unitOrder: 2,
      unitTitle: unit2Title,
      unitDescription: unit2Desc,
      title: 'Tunnel de conversion & KPI simples (Vues → Clics → Clients)',
      durationMin: 9,
      xpReward: 45,
      objective: 'Mesurer où tu perds des prospects et multiplier tes ventes sans forcément payer plus de publicité.',
      conceptSummary:
        'Vendre n’est pas un mystère : c’est un entonnoir (tunnel) chiffré en 3 étapes :\n1. Trafic (Vues) : combien de personnes voient ton message.\n2. Taux de clic (CTR) : % de personnes qui cliquent vers ton offre (ex : 40 clics pour 1 000 vues = 4 %).\n3. Taux de conversion : % de visiteurs qui achètent ou réservent.\n\nAstuce puissante : doubler ton taux de conversion (page plus claire) double ton chiffre d’affaires à budget pub identique !',
      example:
        'Simulation :\n• 1 000 vues × 3 % clics = 30 visiteurs × 10 % conversion = 3 ventes.\n• Si tu améliores le message + la page à 5 % clics et 20 % conversion : 1 000 vues → 50 visiteurs → 10 ventes (x3,3 de revenus avec le même trafic !).',
      keyTakeaways: [
        'Toujours mesurer Vues → Clics → Ventes pour savoir quelle étape réparer.',
        'Peu de clics = retravailler l’accroche. Beaucoup de clics mais 0 vente = retravailler la page/prix.',
        'Améliorer la page de paiement rapporte souvent plus que chercher juste plus de vues.',
      ],
      practicalDrill:
        'Calcule ton tunnel actuel (ou estimé) : Vues hebdo → Clics (%) → Clients (%). Identifie le maillon le plus faible.',
      recap: 'CTR (Accroche) + Conversion (Page & Offre) = pilotage rationnel de la croissance.',
      questions: [
        mkQ(
          'mkt4_q1',
          'scenario',
          'Ta publication fait 2 000 vues et génère 120 clics (très bon 6 %), mais une fois sur ta page, personne n’achète (0 %). Où est le problème ?',
          [
            'Sur la page d’arrivée (offre peu claire, manque de preuve ou paiement bloquant), pas sur l’accroche',
            'L’accroche n’attire pas assez de clics',
            'Il manque des hashtags sur la vidéo',
            'Il faut supprimer le lien vers la page',
          ],
          0,
          'Indice : les gens cliquent déjà bien, donc ils sont intéressés jusqu’à voir la page.',
          'Exact ! Inutile de payer plus de vues tant que la page d’arrivée n’est pas réparée.'
        ),
        mkQ(
          'mkt4_q2',
          'fill_blank',
          'Calcule le taux de clic (CTR) si 1 000 personnes voient ton post et 40 cliquent sur le lien :',
          ['4 %', '40 %', '0,4 %', '25 %'],
          0,
          'Indice : (40 ÷ 1 000) × 100.',
          'Exact ! 40 sur 1 000 correspond à 4 % de taux de clic.',
          { snippet: '(40 clics ÷ 1 000 vues) × 100 = ___' }
        ),
        mkQ(
          'mkt4_q3',
          'mcq',
          'Que faut-il corriger en priorité si ton post fait 1 000 vues mais seulement 2 clics (0,2 %) ?',
          [
            'L’accroche (Hook) et l’appel au clic, car le message ne donne pas envie d’en savoir plus',
            'La couleur du bouton tout en bas de la page de paiement',
            'La facture d’électricité',
            'Le mot de passe admin',
          ],
          0,
          'Indice : ils n’arrivent même pas jusqu’à ta page.',
          'Bravo ! Réparer l’accroche débloque le haut du tunnel.'
        ),
        mkQ(
          'mkt4_q4',
          'true_false',
          'Vrai ou faux : Ajouter 2 chiffres concrets sur un suivi marketing évite de travailler à l’intuition aveugle.',
          [
            'Vrai — ce qui se mesure s’améliore rapidement',
            'Faux — mesurer ses clics fait perdre du temps',
          ],
          0,
          'Indice : savoir si c’est l’accroche ou la page qui bloque économise des semaines.',
          'Exact !'
        ),
      ],
    },
    {
      day: 5,
      unitOrder: 2,
      unitTitle: unit2Title,
      unitDescription: unit2Desc,
      title: 'Closing, suivi WhatsApp/Email et relance élégante',
      durationMin: 8,
      xpReward: 50,
      objective: 'Convertir les prospects indécis grâce à des questions simples et une relance utile (sans harceler).',
      conceptSummary:
        'Beaucoup d’entrepreneurs perdent 50 % de leurs ventes par peur de relancer après un premier « je vais réfléchir ».\n\nComment closer et relancer avec classe :\n1. Découvre le vrai frein en posant une question ouverte (« Qu’est-ce qui te manque pour décider sereinement ? »).\n2. Envoie une relance à forte valeur 48 h plus tard (un cas client proche, une réponse précise, une info utile — jamais juste « Alors ??? »).\n3. Facilite le passage à l’acte avec un lien de paiement direct prêt en 1 clic.',
      example:
        'Relance pro à J+2 :\n« Bonjour [Prénom], j’ai pensé à ton besoin sur [Sujet] — voici un exemple concret qui répond à ta question d’hier. Si tu veux démarrer cette semaine, le lien direct est juste ici. »',
      keyTakeaways: [
        'La majorité des ventes se conclut après 1 à 3 relances courtoises, pas au 1er contact.',
        'Toujours apporter un élément utile dans une relance.',
        'Donner un lien d’action immédiat réduit les abandons.',
      ],
      practicalDrill:
        'Rédige 2 messages courts : 1 question pour comprendre le blocage d’un prospect + 1 relance élégante à J+2.',
      recap: 'Écoute du frein + Relance utile + Lien direct = ventes multipliées sans pression.',
      questions: [
        mkQ(
          'mkt5_q1',
          'best_step',
          'Un prospect intéressé n’a pas encore finalisé son paiement 48 h après votre échange. Quel message de relance fonctionne le mieux ?',
          [
            'Un message bref et chaleureux apportant un exemple utile + le lien direct pour finaliser s’il est prêt',
            '« Pourquoi vous n’avez pas payé ??? »',
            'Ne jamais le recontacter par fierté',
            'Envoyer 12 messages à la minute',
          ],
          0,
          'Indice : rester utile, courtois et faciliter l’étape suivante.',
          'Exact ! Apporter de la valeur dans la relance débloque souvent l’achat tout en renforçant ton image.'
        ),
        mkQ(
          'mkt5_q2',
          'fill_blank',
          'Complète la question ouverte qui révèle la vraie objection cachée derrière « Je vais réfléchir » :',
          ['décider sereinement', 'acheter 10 produits', 'fermer la discussion', 'baisser encore'],
          0,
          'Indice : aide le client à exprimer son doute réel.',
          'Exact ! Cette question calme fait émerger le vrai frein (budget, timing, ou besoin d’une preuve).',
          { snippet: '« Qu’est-ce qu’il faudrait vérifier pour que tu puisses ___ ? »' }
        ),
        mkQ(
          'mkt5_q3',
          'mcq',
          'Pourquoi mettre un bouton de paiement direct clair juste après la validation réduit-il les pertes ?',
          [
            'Chaque étape inutile entre la décision et le paiement fait chuter les ventes',
            'Pour cacher le tarif',
            'Pour obliger à envoyer un courrier postal',
            'Pour ralentir la page',
          ],
          0,
          'Indice : fluidité = conversion.',
          'Bravo ! Moins il y a de clics pour payer, plus le taux de finalisation monte.'
        ),
        mkQ(
          'mkt5_q4',
          'true_false',
          'Vrai ou faux : Un client satisfait devient ton meilleur canal d’acquisition via le parrainage et les recommandations.',
          [
            'Vrai — soigner l’accueil après l’achat génère des clients gratuits et déjà convaincus',
            'Faux — une fois encaissé, il ne faut plus jamais s’occuper du client',
          ],
          0,
          'Indice : garder un client coûte beaucoup moins cher que d’en trouver un nouveau.',
          'Exact !'
        ),
      ],
    },
    {
      day: 6,
      unitOrder: 2,
      unitTitle: unit2Title,
      unitDescription: unit2Desc,
      title: 'Plan d’action complet : Lancer ta campagne en 7 jours',
      durationMin: 10,
      xpReward: 60,
      objective: 'Assembler cible, offre, contenu AIDA, suivi du tunnel et relance dans un plan exécutable dès demain.',
      conceptSummary:
        'Un bon plan marketing tient sur 1 page et s’exécute chaque semaine :\n• Lundi–Mardi : publier 2 contenus AIDA ciblés sur une douleur précise.\n• Mercredi–Jeudi : démontrer le produit par une vidéo ou preuve visuelle + lien direct.\n• Vendredi : mesurer Vues / Clics / Ventes et relancer proprement les prospects intéressés.\n• Samedi : recueillir 1 avis client authentique pour nourrir la semaine suivante.',
      example:
        'Boucle d’amélioration continue : Contenu ciblé → Clics vers offre claire → Preuve sociale → Ajustement chaque vendredi.',
      keyTakeaways: [
        'La régularité sur 4 semaines bat un gros coup isolé sans suite.',
        'Mesurer chaque semaine le ratio Vues → Clics → Ventes.',
        'Transformer chaque réussite client en nouvelle preuve visible.',
      ],
      practicalDrill:
        'Planifie tes 3 actions concrètes des 7 prochains jours (1 message AIDA, 1 preuve visuelle, 1 session de suivi KPI).',
      recap: 'Cible + Offre claire + AIDA + Tunnel chiffré + Suivi = système d’acquisition complet.',
      questions: [
        mkQ(
          'mkt6_q1',
          'order_steps',
          'Remets dans l’ordre les piliers d’un système d’acquisition client complet :',
          [
            'Définir la cible et son problème urgent',
            'Construire une offre à forte valeur perçue',
            'Publier des messages AIDA vers une page claire',
            'Mesurer le tunnel et relancer avec bienveillance',
          ],
          0,
          'Indice : partir de qui tu aides avant de rédiger tes posts et mesurer.',
          'Parfait ! Tu as toute la chaîne logique en main.',
          {
            orderedItems: [
              'Définir la cible et son problème urgent',
              'Construire une offre à forte valeur perçue',
              'Publier des messages AIDA vers une page claire',
              'Mesurer le tunnel et relancer avec bienveillance',
            ],
          }
        ),
        mkQ(
          'mkt6_q2',
          'best_step',
          'À la fin d’une première semaine de campagne, quelle habitude te fait progresser le plus vite ?',
          [
            'Regarder les 3 chiffres (Vues, Clics, Ventes) et améliorer le point le plus faible',
            'Supprimer ton produit si 100 % des gens n’achètent pas dès le jour 1',
            'Changer de cible toutes les 12 heures',
            'Ne jamais demander l’avis des premiers acheteurs',
          ],
          0,
          'Indice : itérer semaine après semaine sur les vrais chiffres.',
          'Exact ! C’est ainsi qu’une offre passe de 1 % à 5 % de conversion.'
        ),
        mkQ(
          'mkt6_q3',
          'mcq',
          'Qu’est-ce qui rassure le plus un nouveau visiteur qui hésite encore sur un site ?',
          [
            'Des témoignages authentiques et résultats concrets d’utilisateurs réels',
            'Un bloc de conditions générales de 20 pages en haut de page',
            'Des icônes qui clignotent dans tous les sens',
            'Aucun détail sur ce qu’il va recevoir',
          ],
          0,
          'Indice : la preuve sociale réduit l’incertitude.',
          'Bravo ! Des preuves authentiques valent dix promesses publicitaires.'
        ),
        mkQ(
          'mkt6_q4',
          'true_false',
          'Vrai ou faux : Même avec un petit budget, une offre très claire et ciblée peut battre de gros concurrents généralistes.',
          [
            'Vrai — la précision du message et l’agilité comptent autant que le budget',
            'Faux — seul celui qui dépense le plus gagne',
          ],
          0,
          'Indice : la pertinence crée le bouche-à-oreille.',
          'Exact ! Félicitations pour ce parcours complet Marketing & Vente.'
        ),
      ],
    },
  ];
}
