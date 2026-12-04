# Radio Thermostat

Lisez et pilotez vos **thermostats Wi-Fi Radio Thermostat** (CT30, CT50, CT80, et les modèles 3M Filtrete qui
en dérivent) depuis Gladys, sur votre réseau local, sans aucun cloud : température de la pièce, consignes de
chauffage et de climatisation, mode, ventilation, ce que fait l'installation en ce moment, et l'humidité sur le
CT80.

> **Développée sans le matériel : vos retours sont les bienvenus.** Cette intégration a été écrite d'après la
> documentation publique « Radio Thermostat Wi-Fi API » et les bibliothèques libres qui l'utilisent
> (radiotherm, Home Assistant, openHAB), et testée contre un thermostat simulé. Si votre thermostat se comporte
> autrement, ouvrez un ticket sur https://github.com/guim31/gladys-radio-thermostat/issues.
>
> Sans lien avec Radio Thermostat Company of America ni 3M. Filtrete est une marque de 3M.

## Prérequis

- Gladys Assistant 5.2 ou plus récent.
- Un Radio Thermostat avec son module Wi-Fi (CT30, CT50, CT80, 3M-50, Filtrete 3M-22/3M-50…), déjà connecté à
  votre Wi-Fi, sur le même réseau local que Gladys.
- Son **adresse IP**. Votre box l'affiche (l'appareil apparaît souvent sous le nom `thermostat-XX-XX-XX`).
  Donnez-lui une adresse fixe (bail DHCP réservé) dans votre box.

## Configuration

Dans Gladys, ouvrez **Intégrations → Radio Thermostat → Configuration** :

| Champ                                       | Rôle                                                                                                                                                      |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adresses IP des thermostats                 | Une ou plusieurs adresses IPv4, séparées par des virgules.                                                                                                |
| Intervalle de rafraîchissement              | Fréquence de lecture de chaque thermostat : 30 s, 1 min (par défaut), 2 ou 5 min. Ces thermostats sont lents, une minute est un bon rythme.               |
| Unité de température                        | Celsius (par défaut) ou Fahrenheit, pour les nouveaux appareils. Le thermostat travaille toujours en °F : Gladys convertit, au demi-degré près.           |
| Autoriser Gladys à piloter les thermostats  | Désactivé par défaut : Gladys ne fait que lire. Activez-le pour changer consignes, mode, ventilation et programme depuis Gladys.                          |
| Maintenir les consignes envoyées par Gladys | Désactivé : une consigne de Gladys dure jusqu'à la période suivante du programme du thermostat. Activé : elle reste jusqu'à la reprise du programme.      |
| Langue des noms des appareils               | Langue des noms donnés aux nouveaux appareils, à leurs fonctionnalités, aux options de ventilation et aux messages des déclencheurs. Français par défaut. |

Enregistrez, puis ouvrez l'onglet **Découverte** : un appareil par thermostat, nommé d'après le nom réglé dans
le thermostat et son modèle, par exemple `Salon (CT50)`. Ajoutez-le à Gladys.

Le bouton **Vérifier les thermostats** lit toutes les adresses d'un coup et indique quels thermostats
répondent, avec leur température.

## L'appareil

| Fonctionnalité            | Dans Gladys                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------- |
| Température               | Température de la pièce, au dixième de degré.                                      |
| Consigne de chauffage     | Température visée en mode chauffage (et la plus basse en auto), au demi-degré.     |
| Consigne de climatisation | Température visée en mode climatisation (et la plus haute en auto), au demi-degré. |
| Mode                      | Arrêt, Chauffage, Climatisation, Auto.                                             |
| Fonctionnement            | Ce que fait l'installation : inactive, chauffe, refroidit.                         |
| Ventilation               | Mode du ventilateur (voir ci-dessous).                                             |
| Humidité                  | Humidité relative, en % (CT80 avec sonde d'humidité seulement).                    |

Les consignes vont de 5 à 32 °C (40 à 90 °F). Gladys les envoie en °F arrondis au demi-degré, comme le
thermostat l'attend, et les affiche au demi-degré de votre unité.

### Ventilation

**Auto** (le ventilateur tourne avec le chauffage ou la climatisation), **Marche** (toujours en marche) et, sur
le CT80 seulement, **Brassage** (le ventilateur tourne une partie du temps). Dans les scènes, Gladys les range
parmi les modes de ventilateur Auto, Fort et Faible.

## Pilotage

Rien n'est envoyé au thermostat tant que **Autoriser Gladys à piloter les thermostats** est désactivé : le
chauffage et la climatisation méritent un choix délibéré. Ensuite :

- une consigne de chauffage s'envoie en mode chauffage ou auto, une consigne de climatisation en mode
  climatisation ou auto, toujours avec le mode en cours : elle ne change jamais le mode d'elle-même. À l'arrêt,
  le thermostat refuse les consignes : choisissez d'abord un mode ;
- par défaut, une consigne de Gladys est temporaire : le programme du thermostat reprend la main à sa période
  suivante. Avec **Maintenir les consignes envoyées par Gladys**, elle reste jusqu'à la reprise du programme ;
- une commande refusée affiche une erreur en rouge dans Gladys, et l'appareil reprend la valeur réelle.

## Widget du tableau de bord

Le widget **Radio Thermostat** affiche, pour le thermostat choisi dans ses réglages :

- la température de la pièce et, sur un CT80, l'humidité (masquable), en direct ;
- le mode, ce qu'il fait, la consigne du mode en cours (les deux en auto), s'il suit son programme, maintient
  sa consigne ou garde une consigne jusqu'à la période suivante, et la ventilation ;
- avec le pilotage activé : des boutons pour baisser ou monter la consigne d'un demi-degré (masquables), et un
  bouton **Maintenir** / **Reprendre le prog.** (affiché s'il est activé dans les réglages du widget ; en auto, seulement si les boutons de consigne sont masqués, faute de place).

## Déclencheurs de scène

**Modifié sur le thermostat** part quand quelqu'un change le mode, une consigne ou la ventilation sur le
thermostat lui-même (ses boutons, son appli), pas Gladys ni le programme. Filtres : le thermostat, et ce qui a
changé (Mode modifié, Consigne de chauffage modifiée, Consigne de climatisation modifiée, Ventilation
modifiée). Variables : `changed`, `previous`, `current` (`off`/`heat`/`cool`/`auto`, `auto`/`circulate`/`on`,
ou la consigne dans votre unité), et `message`, un texte prêt à envoyer comme « Salon (CT50): Consigne de
chauffage modifiée, 19 °C → 22 °C ».

**Thermostat injoignable** part une fois quand un thermostat ne répond plus (environ trois lectures de suite),
et de nouveau seulement s'il a répondu entre-temps. Variables : `host` et `message`.

## Action de scène

**Maintenir ou reprendre le programme** : **Maintenir la consigne** garde la consigne actuelle (le programme ne
la change plus), **Suivre le programme** laisse le thermostat suivre de nouveau son programme hebdomadaire.
Demande le pilotage activé.

## Exemples de scènes

- **Week-end absent** : le vendredi à 18 h, régler la consigne de chauffage à 16 °C, puis **Maintenir ou
  reprendre le programme** → Maintenir la consigne ; le dimanche à 16 h, → Suivre le programme.
- **Quelqu'un a touché au thermostat** : sur **Modifié sur le thermostat**, envoyer
  `{{triggerEvent.data.message}}` sur votre téléphone.
- **Fenêtre ouverte** : quand le détecteur de la fenêtre s'ouvre, passer le mode à Arrêt ; quand elle se
  ferme, revenir en Chauffage.
- **Souci de Wi-Fi** : sur **Thermostat injoignable**, envoyer `{{triggerEvent.data.message}}`.

## Dépannage

- **« Aucun thermostat ne répond »** : vérifiez l'adresse IP (donnez-lui une adresse fixe), que le thermostat
  affiche l'icône Wi-Fi, et que `http://<adresse IP>/tstat` s'ouvre dans un navigateur de votre réseau.
- **Les commandes sont refusées** : activez **Autoriser Gladys à piloter les thermostats**. À l'arrêt,
  choisissez un mode avant une consigne.
- **Réponses lentes ou absentes** : ces thermostats répondent lentement, surtout quand l'installation démarre
  ou s'arrête. L'intégration envoie une requête à la fois et attend jusqu'à 20 secondes ; une réponse
  « occupé » est simplement relue au rafraîchissement suivant. Gardez un rafraîchissement d'une minute ou plus.
- **Plus de détails** : les logs de l'intégration (Gladys → Intégrations → Radio Thermostat → Logs) ne montrent
  que la vie des thermostats au niveau normal ; réglez `LOG_LEVEL=debug` sur le conteneur pour chaque lecture.

## Limites

- API locale seulement (HTTP, port 80, sans mot de passe : tout appareil de votre réseau peut joindre le
  thermostat). Le cloud Radio Thermostat et son appli ne sont pas utilisés.
- Pas de découverte automatique : le thermostat s'annonce par un protocole que le conteneur de Gladys ne voit
  pas. Saisissez son adresse IP.
- Non exposés : les programmes hebdomadaires, les modes de programme du CT80 (A/B, vacances, jour férié), le
  voyant d'énergie, la température déportée, les réglages d'humidificateur et de déshumidificateur du CT80.
- « Modifié sur le thermostat » distingue une consigne changée à la main d'une consigne changée par le
  programme grâce aux indicateurs « override » et « hold » du thermostat : un firmware qui ne les renseigne pas
  ne signale que les changements de mode et de ventilation.

## Modèles pris en charge

CT30 (toutes versions, y compris le 3M-50 et le Filtrete 3M-22 qui en dérivent), CT50, CT80 (Rev A et Rev B),
avec le module Wi-Fi Radio Thermostat (USNAP RTCOA-U Wi-Fi). D'autres modèles qui parlent la même API peuvent
fonctionner.
