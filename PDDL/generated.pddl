(define (problem plan_1)
    (:domain simple_domain)

    (:objects
        AN-1 AN-2 AN-3 AN-4 AN-5 AN-6 DS-1 DS-2 DS-3 DS-4 DS-5 DS-6 - task
        paublanco pauknapp pauupc - person
    )

    (:init
        (free paublanco)
        (free pauknapp)
        (free pauupc)
        (is_predecessor AN-3 AN-4)
        (is_predecessor AN-4 AN-2)
        (is_predecessor AN-6 AN-2)
    )

    (:goal
        (and
            (completed AN-1)
            (completed AN-2)
            (completed AN-3)
            (completed AN-4)
            (completed AN-5)
            (completed AN-6)
            (completed DS-1)
            (completed DS-2)
            (completed DS-3)
            (completed DS-4)
            (completed DS-5)
            (completed DS-6)
        )
    )
)