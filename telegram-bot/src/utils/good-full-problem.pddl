(define (problem assign-tasks)
    (:domain student-tasks-pddlplus)

    (:objects
        t1 t2 t3 - task
        s1 s2 - student
    )

    (:init
        ;; Estat inicial de les tasques
        (not-started t1)
        (not-started t2)
        (not-started t3)

        ;; Estat inicial dels estudiants
        (free s1)
        (free s2)

        ;; Cost de les tasques
        (= (task-cost t1) 5.0)
        (= (task-cost t2) 3.0)
        (= (task-cost t3) 4.0)

        ;; Inicialitzar el temps de procés
        (= (time-spent t1) 0.0)
        (= (time-spent t2) 0.0)
        (= (time-spent t3) 0.0)

        ;; Dependències
        (depends-on t2 t1)
        (depends-on t3 t1)
    )

    (:goal
        (and
            (completed t1)
            (completed t2)
            (completed t3)
        )
    )

    ;; Minimitzar el temps total
    (:metric minimize (total-time))
)