//! The brain of the desk. Not the look.

#![warn(missing_docs)]

/// The desk he opens on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[must_use]
pub struct Desk {
    place: Place,
    room: Room,
}

impl Desk {
    /// Home opens.
    pub fn open() -> Self {
        Self {
            place: Place {
                id: "home",
                plain: "Home",
                coat: "Aegis",
            },
            room: Room::Home,
        }
    }

    /// The place that is open.
    #[must_use]
    pub fn place(&self) -> Place {
        self.place
    }

    /// The six doors Home holds. Order is not where they sit.
    #[must_use]
    pub fn doors(&self) -> &'static [Door] {
        &DOORS
    }

    /// A click opens that door. The five open empty. Calendar opens as the calendar room.
    ///
    /// A click takes a door, not a string.
    ///
    /// ```compile_fail
    /// let mut desk = valdorian_desk::Desk::open();
    /// desk.click("focus");
    /// ```
    pub fn click(&mut self, door: Door) {
        self.place = door.place();
        self.room = match door {
            Door::Calendar => Room::Calendar,
            Door::Focus | Door::Boards | Door::Lyceum | Door::Library | Door::Chat => Room::Empty,
        };
    }

    /// Returns the desk to Home, as it opens. Not a history stack.
    pub fn home(&mut self) {
        *self = Self::open();
    }

    /// The room that is open.
    #[must_use]
    pub fn room(&self) -> Room {
        self.room
    }
}

/// The six doors. Order is not where they sit.
const DOORS: [Door; 6] = [
    Door::Focus,
    Door::Boards,
    Door::Lyceum,
    Door::Library,
    Door::Chat,
    Door::Calendar,
];

/// One of the six doors. A click takes this, not a string.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Door {
    /// A room on Home.
    Focus,
    /// The kanban.
    Boards,
    /// The writing desk.
    Lyceum,
    /// The room that was the book.
    Library,
    /// The room where he talks to the agents.
    Chat,
    /// The room the small grid opens. Diablo's calendar, not a second copy.
    Calendar,
}

impl Door {
    /// The place this door opens.
    #[must_use]
    pub fn place(self) -> Place {
        match self {
            Door::Focus => Place {
                id: "focus",
                plain: "Focus",
                coat: "Vigil",
            },
            Door::Boards => Place {
                id: "boards",
                plain: "Boards",
                coat: "Strategium",
            },
            Door::Lyceum => Place {
                id: "writing-desk",
                plain: "Lyceum",
                coat: "Scriptorium",
            },
            Door::Library => Place {
                id: "library",
                plain: "Library",
                coat: "Athenaeum",
            },
            Door::Chat => Place {
                id: "chat",
                plain: "Chat",
                coat: "Conclave",
            },
            Door::Calendar => Place {
                id: "calendar",
                plain: "Calendar",
                coat: "Chronarium",
            },
        }
    }
}

/// A place on the desk. The id is never shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Place {
    id: &'static str,
    plain: &'static str,
    coat: &'static str,
}

impl Place {
    /// The name that is never shown. It does not change when the paint changes.
    #[must_use]
    pub fn id(self) -> &'static str {
        self.id
    }

    /// The name he sees when the paint is Quiet.
    #[must_use]
    pub fn plain(self) -> &'static str {
        self.plain
    }

    /// The name a place shows when the paint is Custodes.
    #[must_use]
    pub fn coat(self) -> &'static str {
        self.coat
    }

    /// The name he sees. Quiet shows the plain name. Custodes shows the coat.
    #[must_use]
    pub fn shown(self, paint: Paint) -> &'static str {
        match paint {
            Paint::Quiet => self.plain,
            Paint::Custodes => self.coat,
        }
    }
}

/// The paint. Not a color, and not a Themes room.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Paint {
    /// The plain name shows.
    Quiet,
    /// The coat shows.
    Custodes,
}

/// What the open place holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Room {
    /// Home holds the doors. It is not an empty room.
    Home,
    /// A door opened, and the room has nothing in it.
    Empty,
    /// Calendar opened. What the piles hold is not named here.
    Calendar,
}

impl Room {
    /// The five doors open empty. Home does not. Calendar is the calendar room.
    #[must_use]
    pub fn is_empty(self) -> bool {
        matches!(self, Room::Empty)
    }

    /// The names of the piles the room shows, in order. Only Calendar shows any.
    #[must_use]
    pub fn piles(self) -> &'static [&'static str] {
        match self {
            Room::Calendar => &PILES,
            Room::Home | Room::Empty => &[],
        }
    }
}

/// The three piles ADR 0003 names. Names only. Nothing is held under them.
const PILES: [&str; 3] = ["/jahmal/events/", "/jahmal/daily/", "/jahmal/agent/"];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn home_opens() {
        let desk = Desk::open();

        assert_eq!(desk.place().id(), "home");
        assert_eq!(desk.place().plain(), "Home");
        assert_eq!(desk.place().coat(), "Aegis");
        assert!(matches!(desk.room(), Room::Home));
        assert!(!desk.room().is_empty());
    }

    #[test]
    fn home_holds_the_six_doors() {
        let desk = Desk::open();
        let mut names: Vec<_> = desk
            .doors()
            .iter()
            .map(|door| {
                let place = door.place();
                (place.id(), place.plain(), place.coat())
            })
            .collect();
        names.sort();

        assert_eq!(
            names,
            vec![
                ("boards", "Boards", "Strategium"),
                ("calendar", "Calendar", "Chronarium"),
                ("chat", "Chat", "Conclave"),
                ("focus", "Focus", "Vigil"),
                ("library", "Library", "Athenaeum"),
                ("writing-desk", "Lyceum", "Scriptorium"),
            ]
        );
    }

    #[test]
    fn click_opens_that_door() {
        let mut desk = Desk::open();

        desk.click(Door::Focus);

        assert_eq!(desk.place().id(), "focus");
        assert_eq!(desk.place().plain(), "Focus");
        assert_eq!(desk.place().coat(), "Vigil");
        assert!(desk.room().is_empty());
    }

    #[test]
    fn other_doors_open_empty() {
        for door in [Door::Boards, Door::Lyceum, Door::Library, Door::Chat] {
            let mut desk = Desk::open();

            desk.click(door);

            assert_eq!(desk.place(), door.place());
            assert!(desk.room().is_empty());
        }
    }

    #[test]
    fn home_returns_from_each_empty_room() {
        let mut desk = Desk::open();

        for door in [
            Door::Focus,
            Door::Boards,
            Door::Lyceum,
            Door::Library,
            Door::Chat,
        ] {
            desk.click(door);

            assert_eq!(desk.place(), door.place());
            assert!(desk.room().is_empty());

            desk.home();

            assert_eq!(desk.place().id(), "home");
            assert_eq!(desk.place().plain(), "Home");
            assert_eq!(desk.place().coat(), "Aegis");
            assert!(matches!(desk.room(), Room::Home));
            assert!(!desk.room().is_empty());
            assert_eq!(desk, Desk::open());
        }
    }

    #[test]
    fn calendar_opens_without_invented_piles() {
        let mut desk = Desk::open();

        desk.click(Door::Calendar);

        assert_eq!(desk.place().id(), "calendar");
        assert!(matches!(desk.room(), Room::Calendar));
    }

    #[test]
    fn calendar_holds_the_three_piles_and_nothing_else() {
        let mut desk = Desk::open();

        desk.click(Door::Calendar);

        assert_eq!(
            desk.room().piles(),
            ["/jahmal/events/", "/jahmal/daily/", "/jahmal/agent/"]
        );
    }

    #[test]
    fn home_and_the_empty_rooms_hold_no_piles() {
        assert!(Desk::open().room().piles().is_empty());

        for door in [
            Door::Focus,
            Door::Boards,
            Door::Lyceum,
            Door::Library,
            Door::Chat,
        ] {
            let mut desk = Desk::open();

            desk.click(door);

            assert!(desk.room().piles().is_empty());
        }
    }

    #[test]
    fn quiet_shows_the_plain_name() {
        let home = Desk::open().place();
        assert_eq!(home.shown(Paint::Quiet), "Home");
        assert_ne!(home.shown(Paint::Quiet), home.id());

        for door in Desk::open().doors() {
            let place = door.place();
            assert_eq!(place.shown(Paint::Quiet), place.plain());
            assert_ne!(place.shown(Paint::Quiet), place.id());
        }
    }

    #[test]
    fn custodes_shows_the_coat() {
        let home = Desk::open().place();
        assert_eq!(home.shown(Paint::Custodes), "Aegis");
        assert_ne!(home.shown(Paint::Custodes), home.id());

        for door in Desk::open().doors() {
            let place = door.place();
            assert_eq!(place.shown(Paint::Custodes), place.coat());
            assert_ne!(place.shown(Paint::Custodes), place.id());
        }
    }

    #[test]
    fn id_does_not_change_when_the_paint_changes() {
        let home = Desk::open().place();
        assert_eq!(home.id(), "home");
        let _ = home.shown(Paint::Quiet);
        let _ = home.shown(Paint::Custodes);
        assert_eq!(home.id(), "home");

        for door in Desk::open().doors() {
            let place = door.place();
            let id = place.id();
            let _ = place.shown(Paint::Quiet);
            let _ = place.shown(Paint::Custodes);
            assert_eq!(place.id(), id);
        }
    }
}
